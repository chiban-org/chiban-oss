import { and, asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { feeAssessments, refundSettlements, townPayables } from '@/db/schema'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { assessFees } from '@/features/fees/assess'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runVocabularySweeps } from '@/features/lifecycle/vocabulary/sweeps'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, move, openSiteReview, sweep } from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import {
  XX_INTAKE_LINE,
  XX_LATE_REVIEW,
  XX_SECOND_REFUND,
  xxElapsedRefundDecidedOpenPack,
  xxFeesBarredPack,
  xxMixedUnitRefundPack,
  xxRefundOnAbandonPack,
  xxRefundPack,
  xxTwoRefundsOnOneLinePack,
} from '@/test/packs/xx/vocabulary/refunds'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function openCase(pack: StatePack, takenUp = '2027-01-15'): Promise<void> {
  world = await setupExtensionWorld(handle.db, pack)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  expect(await move(handle.db, world, ref, 'take_up', {}, takenUp)).toMatchObject({
    ok: true,
  })
}

async function intakeAssessments() {
  return await handle.db
    .select()
    .from(feeAssessments)
    .where(and(eq(feeAssessments.applicationId, ref.id), eq(feeAssessments.stage, 'at_intake')))
    .orderBy(asc(feeAssessments.sequence))
}

async function pay(cents: number): Promise<void> {
  const [assessment] = await intakeAssessments()
  const paid = await recordCounterPayment(
    handle.db,
    world.staff,
    {
      method: 'cash',
      amountCents: cents,
      payerName: 'Pat Applicant',
      allocations: [
        {
          targetKind: 'fee_assessment_line',
          applicationId: ref.id,
          feeAssessmentId: assessment?.id ?? '',
          stage: 'at_intake',
          feeCode: XX_INTAKE_LINE,
          amountCents: cents,
        },
      ],
    },
    signal,
    at16('2027-01-05'),
  )
  expect(paid).toMatchObject({ ok: true })
}

function vote(outcome: string, day: string): Record<string, string> {
  return {
    outcome,
    voted_on: day,
    motion: 'Move on the site review.',
    votes_for: '4',
    votes_against: '1',
    votes_abstain: '0',
    votes_recused: '0',
  }
}

async function decide(day: string): Promise<void> {
  const sent = await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    'decide',
    vote('grant', day),
    at16(day),
  )
  expect(sent).toEqual({ ok: true, message: expect.any(String) })
}

async function settlements() {
  return (
    await handle.db.select().from(refundSettlements).where(eq(refundSettlements.caseId, ref.id))
  ).map((s) => [s.refundKey, s.settledOn, s.reducedCents, s.payableCents])
}

async function payables() {
  return (await handle.db.select().from(townPayables).where(eq(townPayables.caseId, ref.id))).map(
    (p) => [p.kind, p.sourceKey, p.principalCents, p.ledgerRefundableCents],
  )
}

async function intakeTotals(): Promise<number[]> {
  return (await intakeAssessments()).map((a) => a.totalCents)
}

describe('a refund settled when the decision clock is met late', () => {
  beforeEach(async () => {
    await openCase(xxRefundPack('met_late'))
  })

  it('turns the refund into a payable when the fee is paid in full', async () => {
    await pay(10000)
    await decide('2027-02-18')
    expect(await payables()).toEqual([['refund', XX_LATE_REVIEW, 5000, 5000]])
    expect(await intakeTotals()).toEqual([10000])
    expect(await settlements()).toEqual([[XX_LATE_REVIEW, '2027-02-18', 0, 5000]])
  })

  it('lowers the unpaid fee when nothing is paid', async () => {
    await decide('2027-02-18')
    expect(await intakeTotals()).toEqual([10000, 5000])
    expect(await payables()).toEqual([])
    expect(await settlements()).toEqual([[XX_LATE_REVIEW, '2027-02-18', 5000, 0]])
  })

  it('lowers the unpaid part first when part is paid', async () => {
    await pay(2000)
    await decide('2027-02-18')
    expect(await intakeTotals()).toEqual([10000, 5000])
    expect(await payables()).toEqual([])
  })

  it('settles nothing more when the board decides again after a reconsideration', async () => {
    await pay(10000)
    await decide('2027-02-18')
    expect(
      await submitPanelForm(
        handle.db,
        world.staff,
        ref,
        'reconsider',
        vote('reopen', '2027-02-20'),
        at16('2027-02-20'),
      ),
    ).toMatchObject({ ok: true })
    await decide('2027-02-25')
    expect(await settlements()).toEqual([[XX_LATE_REVIEW, '2027-02-18', 0, 5000]])
    expect(await payables()).toEqual([['refund', XX_LATE_REVIEW, 5000, 5000]])
  })
})

describe('a refund settled while the case stays open past the clock', () => {
  beforeEach(async () => {
    await openCase(xxRefundPack('elapsed_while_open'))
  })

  it('settles once the day after the due date and not again', async () => {
    expect(await runVocabularySweeps(handle.db, '2027-02-16' as CivilDate, signal)).toEqual({
      failures: [],
    })
    expect(await runVocabularySweeps(handle.db, '2027-02-17' as CivilDate, signal)).toEqual({
      failures: [],
    })
    expect(await settlements()).toEqual([[XX_LATE_REVIEW, '2027-02-16', 5000, 0]])
    expect(await intakeTotals()).toEqual([10000, 5000])
  })

  it('settles nothing on the due date itself', async () => {
    await runVocabularySweeps(handle.db, '2027-02-15' as CivilDate, signal)
    expect(await settlements()).toEqual([])
  })
})

describe('an elapsed refund on a case a late decision leaves open', () => {
  it('settles when the late move meets the clock before the next sweep', async () => {
    await openCase(xxElapsedRefundDecidedOpenPack())
    await decide('2027-02-18')
    await runVocabularySweeps(handle.db, '2027-02-19' as CivilDate, signal)
    expect(await settlements()).toEqual([[XX_LATE_REVIEW, '2027-02-18', 5000, 0]])
  })
})

describe('a greater-of refund mixing calendar and business days', () => {
  it('counts each branch in its own unit', async () => {
    await openCase(xxMixedUnitRefundPack(), '2027-01-20')
    await pay(10000)
    await decide('2027-02-22')
    expect(await payables()).toEqual([['refund', XX_LATE_REVIEW, 300, 300]])
  })
})

describe('two refund rules on one fee line', () => {
  it('never owe more together than the fee', async () => {
    await openCase(xxTwoRefundsOnOneLinePack())
    await pay(10000)
    await decide('2027-02-18')
    expect(await payables()).toEqual([
      ['refund', XX_LATE_REVIEW, 7500, 7500],
      ['refund', XX_SECOND_REFUND, 2500, 2500],
    ])
  })
})

describe('the refund_fee effect', () => {
  it('settles the refund on the move that names it', async () => {
    await openCase(xxRefundOnAbandonPack())
    await pay(4000)
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      ref,
      'abandon',
      { acted_on: '2027-01-20' },
      at16('2027-01-20'),
    )
    expect(sent).toMatchObject({ ok: true })
    expect(await settlements()).toEqual([[XX_LATE_REVIEW, '2027-01-20', 5000, 0]])
    expect(await intakeTotals()).toEqual([10000, 5000])
  })
})

describe('fees barred by an elapsed clock', () => {
  beforeEach(async () => {
    await openCase(xxFeesBarredPack())
  })

  async function assessApproval() {
    return await handle.db.transaction((tx) =>
      assessFees(
        tx,
        ref.id,
        'at_approval',
        world.staff,
        signal,
        undefined,
        '2027-02-16' as CivilDate,
      ),
    )
  }

  it('assesses approval fees while the barring clock runs', async () =>
    expect(await assessApproval()).toMatchObject({ ok: true }))

  it('refuses approval fees once the barring clock has elapsed', async () => {
    await sweep(handle.db, '2027-02-16')
    expect(await assessApproval()).toEqual({ ok: false, error: 'fees_barred' })
  })
})
