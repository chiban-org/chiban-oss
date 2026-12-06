import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, feeAssessments, ledgerAllocations, ledgerEntries } from '@/db/schema'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { refundEntry } from '@/features/ledger/reversals'
import { activePack } from '@/features/packs/registry'
import { boardTypeBody, submitBoardApplication } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { FOLLOW_UP_NOW, finalAction, followUpContext, moveTo } from '@/test/followUpFixtures'
import { XX_REZONING_KEY } from '@/test/packs/xx/followUps'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

const PAID_REZONING_TYPE = 'REZP'
const CLERK_FEES = {
  key: 'clerk-fees',
  lines: [
    {
      code: 'clerk_filing',
      label: 'clerk_filing',
      due: 'at_intake',
      expr: { op: 'flat', cents: 4600 },
      townSets: true,
    },
    {
      code: 'clerk_completion',
      label: 'clerk_completion',
      due: 'at_intake',
      expr: { op: 'flat', cents: 1050 },
      townSets: true,
    },
  ],
}

export async function publishClerkFees(): Promise<void> {
  const { db, world } = followUpContext()
  await saveAndPublish(db, world.admin, 'fee_schedule', CLERK_FEES.key, CLERK_FEES)
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    PAID_REZONING_TYPE,
    boardTypeBody(
      XX_REZONING_KEY,
      PAID_REZONING_TYPE,
      PAID_REZONING_TYPE,
      { feeScheduleKey: CLERK_FEES.key },
      activePack(),
    ),
  )
}

export async function paidRezoning(): Promise<string> {
  const { db, world } = followUpContext()
  const applicationId = await submitBoardApplication(db, world, PAID_REZONING_TYPE, '2027-03-02')
  const [assessment] = await db
    .select({ id: feeAssessments.id })
    .from(feeAssessments)
    .where(eq(feeAssessments.applicationId, applicationId))
  const line = (feeCode: string, amountCents: number) => ({
    targetKind: 'fee_assessment_line' as const,
    applicationId,
    feeAssessmentId: assessment?.id ?? '',
    stage: 'at_intake' as const,
    feeCode,
    amountCents,
  })
  const paid = await recordCounterPayment(
    db,
    world.staff,
    {
      method: 'cash',
      amountCents: 5650,
      payerName: 'Pat Owner',
      allocations: [line('clerk_filing', 4600), line('clerk_completion', 1050)],
    },
    signal,
    FOLLOW_UP_NOW,
  )
  if (!paid.ok) throw new AppError(ErrorIds.DB_INVARIANT, `payment failed: ${paid.error}`)
  return applicationId
}

export async function deniedPaidRezoning(): Promise<string> {
  const { db } = followUpContext()
  const id = await paidRezoning()
  await finalAction(id, 'denied', '2027-05-03' as CivilDate)
  await db
    .update(applications)
    .set({ state: 'denied', stateCategory: 'closed_denied' })
    .where(eq(applications.id, id))
  return id
}

export async function withdrawnPaidRezoning(): Promise<string> {
  const id = await paidRezoning()
  await moveTo(id, 'withdrawn')
  return id
}

export async function refundBothLines(applicationId: string): Promise<void> {
  const { db } = followUpContext()
  const [payment] = await db
    .select({ id: ledgerEntries.id })
    .from(ledgerEntries)
    .innerJoin(ledgerAllocations, eq(ledgerAllocations.entryId, ledgerEntries.id))
    .where(
      and(
        eq(ledgerEntries.entryType, 'payment'),
        eq(ledgerAllocations.applicationId, applicationId),
      ),
    )
  const finance = await staffActor(db, 'finance')
  const refunded = await refundEntry(
    db,
    finance,
    { entryId: payment?.id ?? '', amountCents: 5650, reason: 'No land use restriction imposed' },
    signal,
    { now: FOLLOW_UP_NOW },
  )
  if (!refunded.ok)
    throw new AppError(ErrorIds.DB_INVARIANT, `refund failed: ${JSON.stringify(refunded.error)}`)
}
