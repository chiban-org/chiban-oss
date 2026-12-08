import { and, desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, feeAssessments, projectParties, townPayables } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { assessFees } from '@/features/fees/assess'
import { feeBalance } from '@/features/ledger/feeBalance'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { BOARD_FEES } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, move, openSiteReview } from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import { lateReviewRefund, xxRefundPack } from '@/test/packs/xx/vocabulary/refunds'
import { postAction, submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'

const signal = new AbortController().signal
const RENEWAL = 'renewal'

let handle: TestDb
let world: LifecycleWorld
let finance: Actor
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  const pack = xxRefundPack('met_late', {
    refunds: [{ ...lateReviewRefund('met_late'), lines: [RENEWAL] }],
  })
  world = await setupExtensionWorld(handle.db, pack)
  await saveAndPublish(handle.db, world.admin, 'fee_schedule', BOARD_FEES.key, {
    ...BOARD_FEES,
    lines: [
      ...BOARD_FEES.lines,
      { code: RENEWAL, label: 'Renewal', due: 'at_renewal', expr: { op: 'flat', cents: 10000 } },
    ],
  })
  finance = await staffActor(handle.db, 'finance')
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function assessRenewal(): Promise<void> {
  const assessed = await handle.db.transaction((tx) =>
    assessFees(tx, ref.id, 'at_renewal', world.staff, signal),
  )
  expect(assessed).toMatchObject({ ok: true })
}

async function payRenewal(): Promise<string> {
  const [renewal] = await handle.db
    .select()
    .from(feeAssessments)
    .where(and(eq(feeAssessments.applicationId, ref.id), eq(feeAssessments.stage, 'at_renewal')))
    .orderBy(desc(feeAssessments.sequence))
  const paid = await recordCounterPayment(
    handle.db,
    world.staff,
    {
      method: 'cash',
      amountCents: 10000,
      payerName: 'Pat Applicant',
      allocations: [
        {
          targetKind: 'fee_assessment_line',
          applicationId: ref.id,
          feeAssessmentId: renewal?.id ?? '',
          stage: 'at_renewal',
          feeCode: RENEWAL,
          amountCents: 10000,
        },
      ],
    },
    signal,
    at16('2027-01-05'),
  )
  if (!paid.ok) throw new Error(paid.error)
  return paid.value.entryId
}

async function decideLate(): Promise<void> {
  const sent = await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    'decide',
    {
      outcome: 'grant',
      voted_on: '2027-02-18',
      motion: 'Move to grant.',
      votes_for: '4',
      votes_against: '1',
      votes_abstain: '0',
      votes_recused: '0',
    },
    at16('2027-02-18'),
  )
  expect(sent).toMatchObject({ ok: true })
}

async function payOut(reversesEntryId: string): Promise<void> {
  const [payable] = await handle.db
    .select()
    .from(townPayables)
    .where(eq(townPayables.caseId, ref.id))
  const [app] = await handle.db.select().from(applications).where(eq(applications.id, ref.id))
  const [party] = await handle.db
    .select()
    .from(projectParties)
    .where(eq(projectParties.projectId, app?.projectId ?? ''))
  const { payOutAction } = await import('@/app/(staff)/staff/money/actions')
  const sent = await postAction(
    handle.db,
    finance,
    payOutAction,
    {
      payableId: payable?.id ?? '',
      payeePartyId: party?.id ?? '',
      reversesEntryId,
      paidOn: '2027-03-01',
      method: 'check',
      reference: 'Check 2213',
    },
    at16('2027-03-01'),
  )
  expect(sent).toMatchObject({ ok: true })
}

async function renewalLine() {
  const balance = await feeBalance(handle.db, ref.id, signal)
  const line = balance.lines.find((l) => l.stage === 'at_renewal' && l.feeCode === RENEWAL)
  return [line?.assessedCents, line?.paidCents, line?.dueCents]
}

describe('paying out a refund of a paid renewal', () => {
  it('leaves nothing due on the renewal', async () => {
    await assessRenewal()
    const entry = await payRenewal()
    await decideLate()
    await payOut(entry)
    expect(await renewalLine()).toEqual([5000, 5000, 0])
  })

  it('charges the next renewal in full', async () => {
    await assessRenewal()
    const entry = await payRenewal()
    await decideLate()
    await payOut(entry)
    await assessRenewal()
    expect(await renewalLine()).toEqual([15000, 5000, 10000])
  })

  it('takes a payment on the renewal once the credit is its latest row', async () => {
    await assessRenewal()
    const entry = await payRenewal()
    await assessRenewal()
    await decideLate()
    await payOut(entry)
    expect(await renewalLine()).toEqual([10000, 0, 10000])
    await payRenewal()
    expect(await renewalLine()).toEqual([10000, 10000, 0])
  })
})
