import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { feeAssessments } from '@/db/schema'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { activePack } from '@/features/packs/registry'
import { boardTypeBody, submitBoardApplication } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { FOLLOW_UP_NOW, followUpContext } from '@/test/followUpFixtures'
import { XX_REZONING_KEY } from '@/test/packs/xx/followUps'

const signal = new AbortController().signal

const MIXED_TYPE = 'REZM'
const flat = (code: string, cents: number) => ({
  code,
  label: code,
  due: 'at_intake',
  expr: { op: 'flat', cents },
  townSets: true,
})

export async function publishMixedFees(): Promise<void> {
  const { db, world } = followUpContext()
  const schedule = {
    key: 'mixed-fees',
    lines: [flat('application', 5000), flat('clerk_filing', 4000), flat('clerk_completion', 1000)],
  }
  await saveAndPublish(db, world.admin, 'fee_schedule', schedule.key, schedule)
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    MIXED_TYPE,
    boardTypeBody(
      XX_REZONING_KEY,
      MIXED_TYPE,
      MIXED_TYPE,
      { feeScheduleKey: schedule.key },
      activePack(),
    ),
  )
}

export async function paidMixedRezoning(): Promise<string> {
  const { db, world } = followUpContext()
  const applicationId = await submitBoardApplication(db, world, MIXED_TYPE, '2027-03-02')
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
      amountCents: 10000,
      payerName: 'Pat Owner',
      allocations: [
        line('application', 5000),
        line('clerk_filing', 4000),
        line('clerk_completion', 1000),
      ],
    },
    signal,
    FOLLOW_UP_NOW,
  )
  if (!paid.ok) throw new AppError(ErrorIds.DB_INVARIANT, `payment failed: ${paid.error}`)
  return applicationId
}
