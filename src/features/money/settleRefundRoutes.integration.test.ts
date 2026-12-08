import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { feeAssessments, refundSettlements, townPayables } from '@/db/schema'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { assessFees } from '@/features/fees/assess'
import { feeBalance } from '@/features/ledger/feeBalance'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runVocabularySweeps } from '@/features/lifecycle/vocabulary/sweeps'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { boardIdOf, scheduleMeetings } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, move, openSiteReview, sweep } from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import {
  XX_INTAKE_LINE,
  XX_LATE_REVIEW,
  xxFeesBarredPack,
  xxRateRefundPack,
  xxRefundByDecisionFormPack,
  xxRefundPack,
} from '@/test/packs/xx/vocabulary/refunds'
import { postAction, submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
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

async function openCase(pack: StatePack): Promise<void> {
  world = await setupExtensionWorld(handle.db, pack)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
}

async function payInFull(): Promise<string> {
  return await payPart(10000)
}

async function payOutPart(entry: string, day: string): Promise<void> {
  const [payable] = await handle.db.select().from(townPayables)
  const party = await handle.db.query.projectParties.findFirst()
  const { payOutAction } = await import('@/app/(staff)/staff/money/actions')
  const paidOut = await postAction(
    handle.db,
    await staffActor(handle.db, 'finance'),
    payOutAction,
    {
      payableId: payable?.id ?? '',
      paidOn: day,
      payeePartyId: party?.id ?? '',
      method: 'check',
      reference: 'Check 2214',
      reversesEntryId: entry,
    },
    at16(day),
  )
  expect(paidOut).toMatchObject({ ok: true })
  expect((await handle.db.select().from(townPayables))[0]?.closedOn).toBeNull()
}

async function payPart(cents: number): Promise<string> {
  const [assessment] = await handle.db
    .select()
    .from(feeAssessments)
    .where(eq(feeAssessments.applicationId, ref.id))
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
  if (!paid.ok) throw new Error(paid.error)
  return paid.value.entryId
}

async function settlements() {
  return (
    await handle.db
      .select()
      .from(refundSettlements)
      .where(eq(refundSettlements.caseId, ref.id))
      .orderBy(asc(refundSettlements.settledOn))
  ).map((s) => [s.settledOn, s.reducedCents, s.payableCents])
}

describe('a late decision recorded through the board decision form', () => {
  it('settles the refund', async () => {
    await openCase(xxRefundByDecisionFormPack())
    await scheduleMeetings(handle.db, world.staff, 'planning', ['2027-02-18'])
    await payInFull()
    const boardId = await boardIdOf(handle.db, 'land_board')
    const meetings = await handle.db.query.boardMeetings.findMany({
      where: (m, { and, eq: equals }) =>
        and(equals(m.meetingDate, '2027-02-18'), equals(m.boardId, boardId)),
    })
    const { recordDecisionWithoutHearingAction } = await import(
      '@/app/(staff)/staff/boards/hearings/decisionActions'
    )
    const sent = await postAction(
      handle.db,
      world.staff,
      recordDecisionWithoutHearingAction,
      {
        applicationId: ref.id,
        meetingId: meetings[0]?.id ?? '',
        votedOn: '2027-02-18',
        outcome: 'approved',
        motion: 'Move to approve.',
        votes: ['Avery Stone: for', 'Robin Vale: for', 'Morgan Reed: for'].join('\n'),
        findings: 'The plan meets each standard of the act.',
      },
      at16('2027-02-18'),
    )
    expect(sent).toMatchObject({ ok: true })
    expect(await settlements()).toEqual([['2027-02-18', 0, 5000]])
  })
})

describe('a refund that grows with lateness after part of it was paid out', () => {
  it('measures the later settlement against the fee as first assessed', async () => {
    await openCase(xxRateRefundPack())
    const entry = await payInFull()
    await runVocabularySweeps(handle.db, '2027-02-18' as CivilDate, signal)
    const [payable] = await handle.db.select().from(townPayables)
    expect(payable).toMatchObject({ principalCents: 3000, sourceKey: XX_LATE_REVIEW })
    const party = await handle.db.query.projectParties.findFirst()
    const { payOutAction } = await import('@/app/(staff)/staff/money/actions')
    const paidOut = await postAction(
      handle.db,
      await staffActor(handle.db, 'finance'),
      payOutAction,
      {
        payableId: payable?.id ?? '',
        paidOn: '2027-02-19',
        payeePartyId: party?.id ?? '',
        method: 'check',
        reference: 'Check 2209',
        reversesEntryId: entry,
      },
      at16('2027-02-19'),
    )
    expect(paidOut).toMatchObject({ ok: true })
    await runVocabularySweeps(handle.db, '2027-02-20' as CivilDate, signal)
    expect(await settlements()).toEqual([
      ['2027-02-18', 0, 3000],
      ['2027-02-20', 0, 2000],
    ])
  })
})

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

async function reassessIntake(): Promise<number | null> {
  const assessed = await handle.db.transaction((tx) =>
    assessFees(tx, ref.id, 'at_intake', world.staff, signal, undefined, '2027-02-20' as CivilDate),
  )
  return assessed.ok ? assessed.value.totalCents : null
}

describe('a reassessment after a refund was settled', () => {
  it('keeps a reduction of the unpaid fee', async () => {
    await openCase(xxRefundPack('met_late'))
    await decideLate()
    expect(await reassessIntake()).toBe(5000)
  })

  it('keeps a reduction made when the refund was paid out', async () => {
    await openCase(xxRefundPack('met_late'))
    const entry = await payInFull()
    await decideLate()
    const [payable] = await handle.db.select().from(townPayables)
    const party = await handle.db.query.projectParties.findFirst()
    const { payOutAction } = await import('@/app/(staff)/staff/money/actions')
    const paidOut = await postAction(
      handle.db,
      await staffActor(handle.db, 'finance'),
      payOutAction,
      {
        payableId: payable?.id ?? '',
        paidOn: '2027-02-19',
        payeePartyId: party?.id ?? '',
        method: 'check',
        reference: 'Check 2210',
        reversesEntryId: entry,
      },
      at16('2027-02-19'),
    )
    expect(paidOut).toMatchObject({ ok: true })
    expect(await reassessIntake()).toBe(5000)
    expect((await feeBalance(handle.db, ref.id, signal)).dueCents).toBe(0)
  })
})

describe('a decision after fees are barred', () => {
  it('is still recorded', async () => {
    await openCase(xxFeesBarredPack())
    await sweep(handle.db, '2027-02-16')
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
  })
})

describe('a refund paid out in part', () => {
  it('measures a later settlement against the fee as first assessed', async () => {
    await openCase(xxRateRefundPack())
    const part = await payPart(2000)
    await payPart(8000)
    await runVocabularySweeps(handle.db, '2027-02-18' as CivilDate, signal)
    await payOutPart(part, '2027-02-19')
    await runVocabularySweeps(handle.db, '2027-02-20' as CivilDate, signal)
    expect(await settlements()).toEqual([
      ['2027-02-18', 0, 3000],
      ['2027-02-20', 0, 2000],
    ])
  })

  it('keeps the paid-out cut on a reassessment', async () => {
    await openCase(xxRefundPack('met_late'))
    const part = await payPart(4000)
    await payPart(6000)
    await decideLate()
    await payOutPart(part, '2027-02-19')
    expect(await reassessIntake()).toBe(6000)
  })
})
