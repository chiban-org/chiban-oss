import { and, asc, desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appealNodes, feeAssessments } from '@/db/schema'
import { recordCourtRuling } from '@/features/appeals/courtRuling'
import { finality } from '@/features/appeals/finality'
import { addAppealNode } from '@/features/appeals/graph'
import { feeBalance } from '@/features/ledger/feeBalance'
import { postEntry } from '@/features/ledger/postEntry'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_HOOK_WINDOW_KEY } from '@/test/packs/xx/hookLifecycle'
import { insertOpenAttempt, setupPayments } from '@/test/paymentFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (day: string) => new Date(`${day}T16:00:00Z`)

let handle: TestDb
let world: LifecycleWorld
const steps = () => hookSteps(handle.db, world)

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function petitionOn(nodeId: string, on: string): Promise<string> {
  const added = await addAppealNode(
    handle.db,
    world.staff,
    { parentId: nodeId, kind: 'court_petition', occurredOn: d(on) },
    signal,
    at('2027-06-13'),
  )
  return added.ok ? added.value.nodeId : ''
}

async function payApproval(ref: CaseRef) {
  const [assessment] = await handle.db
    .select()
    .from(feeAssessments)
    .where(and(eq(feeAssessments.applicationId, ref.id), eq(feeAssessments.stage, 'at_approval')))
    .orderBy(desc(feeAssessments.sequence))
  await handle.db.transaction((tx) =>
    postEntry(
      tx,
      {
        entryType: 'payment',
        method: 'cash',
        amountCents: 5000,
        postedAt: at('2027-06-10'),
        payerName: 'Rowan Hale',
        actor: { kind: 'user', userId: world.staff.userId },
        allocations: [
          {
            targetKind: 'fee_assessment_line',
            applicationId: ref.id,
            feeAssessmentId: assessment?.id ?? '',
            stage: 'at_approval',
            feeCode: 'approval',
            amountCents: 5000,
          },
        ],
      },
      signal,
    ),
  )
}

const totals = async (ref: CaseRef) =>
  (
    await handle.db
      .select({ totalCents: feeAssessments.totalCents })
      .from(feeAssessments)
      .where(and(eq(feeAssessments.applicationId, ref.id), eq(feeAssessments.stage, 'at_approval')))
      .orderBy(asc(feeAssessments.sequence))
  ).map((r) => r.totalCents)

describe('supersede', () => {
  it('supersedes the fired move and keeps its node in the history', async () => {
    const fired = await steps().firedGrant('2027-06-08')
    const done = await steps().tryMove(fired.ref, 'vote_late_refuse', '2027-05-29', {
      now: at('2027-06-13'),
    })
    expect(done.ok).toBe(true)
    const moves = (await steps().movesOf(fired.ref)).filter((m) => m.transitionKey !== 'open_case')
    expect(moves).toEqual([
      expect.objectContaining({ transitionKey: 'by_law_grant', supersededBy: expect.any(String) }),
      expect.objectContaining({ transitionKey: 'vote_late_refuse', supersededBy: null }),
    ])
    const [node] = await handle.db
      .select()
      .from(appealNodes)
      .where(eq(appealNodes.id, fired.nodeId))
    expect(node?.supersededAt).toBeInstanceOf(Date)
    const live = (await clocksForCase(handle.db, fired.ref)).filter(
      (c) => c.ruleKey === XX_HOOK_WINDOW_KEY && c.status !== 'superseded',
    )
    expect(live.map((c) => ({ startDate: c.startDate, currentDue: c.currentDue }))).toEqual([
      { startDate: '2027-05-29', currentDue: '2027-06-28' },
    ])
  })

  it('refuses while a petition targets the fired move, then supersedes after dismissal', async () => {
    const fired = await steps().firedGrant('2027-06-08')
    const petitionId = await petitionOn(fired.nodeId, '2027-06-12')
    const refused = await steps().tryMove(fired.ref, 'vote_late_refuse', '2027-05-29', {
      now: at('2027-06-13'),
    })
    expect(refused.ok ? null : refused.error).toBe('effect_failed')
    await recordCourtRuling(
      handle.db,
      world.staff,
      { petitionId, ruledOn: d('2027-06-20'), outcome: 'dismissed' },
      signal,
      at('2027-06-20'),
    )
    const done = await steps().tryMove(fired.ref, 'vote_late_refuse', '2027-05-29', {
      now: at('2027-06-21'),
    })
    expect(done.ok).toBe(true)
    const nodes = await handle.db
      .select()
      .from(appealNodes)
      .where(eq(appealNodes.applicationId, fired.ref.id))
    expect(nodes.find((n) => n.id === fired.nodeId)?.supersededAt).toBeInstanceOf(Date)
    expect(nodes.find((n) => n.id === petitionId)).toMatchObject({
      status: 'resolved',
      outcome: 'dismissed',
    })
    expect(
      nodes.find((n) => n.kind === 'planning_decision' && n.supersededAt === null),
    ).toMatchObject({
      occurredOn: '2027-05-29',
      outcome: 'denied',
    })
    const added = await addAppealNode(
      handle.db,
      world.staff,
      { parentId: fired.nodeId, kind: 'court_petition', occurredOn: d('2027-06-21') },
      signal,
      at('2027-06-21'),
    )
    expect(added.ok ? null : added.error).toBe('not_found')
    expect((await finality(handle.db, fired.ref.id, d('2027-06-21'), signal)).finalOn).toBeNull()
  })

  it('keeps a paid fee when a late vote matches the approval', async () => {
    const fired = await steps().firedGrant('2027-06-08', { withApprovalFee: true })
    await payApproval(fired.ref)
    const done = await steps().tryMove(fired.ref, 'vote_late_grant', '2027-05-29', {
      now: at('2027-06-13'),
    })
    expect(done.ok).toBe(true)
  })

  it('refuses on a paid fee and leaves everything as it was', async () => {
    const fired = await steps().firedGrant('2027-06-08', { withApprovalFee: true })
    await payApproval(fired.ref)
    const refused = await steps().tryMove(fired.ref, 'vote_late_refuse', '2027-05-29', {
      now: at('2027-06-13'),
    })
    expect(refused.ok ? null : refused.error).toBe('effect_failed')
    expect(await steps().rowOf(fired.ref)).toMatchObject({ state: 'granted_by_law' })
    expect(
      (await feeBalance(handle.db, fired.ref.id, signal)).lines.some((l) => l.paidCents > 0),
    ).toBe(true)
  })

  it('reverses an unpaid approval fee once', async () => {
    const fired = await steps().firedGrant('2027-06-08', { withApprovalFee: true })
    expect(await totals(fired.ref)).toEqual([5000])
    const done = await steps().tryMove(fired.ref, 'vote_late_refuse', '2027-05-29', {
      now: at('2027-06-14'),
    })
    expect(done.ok).toBe(true)
    expect(await totals(fired.ref)).toEqual([5000, 0])
  })

  it.each([
    ['pending', false],
    ['unknown', true],
  ])('refuses on a %s payment attempt and reverses nothing', async (_name, outcomeUnknown) => {
    const fired = await steps().firedGrant('2027-06-08', { withApprovalFee: true })
    const { accountId } = await setupPayments(handle.db, world.admin)
    await insertOpenAttempt(handle.db, { accountId, applicationId: fired.ref.id, outcomeUnknown })
    const refused = await steps().tryMove(fired.ref, 'vote_late_refuse', '2027-05-29', {
      now: at('2027-06-13'),
    })
    expect(refused.ok ? null : refused.error).toBe('effect_failed')
    expect(await totals(fired.ref)).toEqual([5000])
    expect(await steps().rowOf(fired.ref)).toMatchObject({ state: 'granted_by_law' })
  })

  it('dates a late vote before the by-law move but not before the latest staff move', async () => {
    const fired = await steps().firedGrant('2027-06-08')
    await steps().moveOn(fired.ref, 'note_late', '2027-05-20')
    const early = await steps().tryMove(fired.ref, 'vote_late_refuse', '2027-05-19', {
      now: at('2027-06-13'),
    })
    expect(early.ok ? null : early.error).toBe('date_out_of_range')
    const fine = await steps().tryMove(fired.ref, 'vote_late_refuse', '2027-05-29', {
      now: at('2027-06-13'),
    })
    expect(fine.ok).toBe(true)
  })
})
