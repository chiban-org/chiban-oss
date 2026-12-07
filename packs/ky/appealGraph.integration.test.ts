import { KY_PACK } from '@packs/ky'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appealNodes, appeals } from '@/db/schema'
import { addAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { addAppealNode } from '@/features/appeals/graph'
import { adoptStarter } from '@/features/config/adoptStarter'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { BOARD_FIXTURE_NOW } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { voteBesideKeyShare } from '@/test/keyShareRace'
import { larkhavenWorld } from '@/test/kyBoardOfAdjustmentFixtures'
import { atSuiteTime, useSuiteClock } from '@/test/packSuite/clock'
import type { SuiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'
import '@/features/packs/registryAbutters'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: SuiteWorld

useSuiteClock()
beforeEach(async () => {
  handle = await makeTestDb()
  world = await larkhavenWorld(handle.db)
  const adopted = await adoptStarter(handle.db, world.admin, 'ky.starter.boa_admin_appeal', signal)
  if (!adopted.ok) throw new Error(JSON.stringify(adopted.error))
  setActivePackForTest(kyWithoutExclusions())
})

function kyWithoutExclusions() {
  return {
    ...KY_PACK,
    appealRoutes: KY_PACK.appealRoutes.map(({ excludedClassifications, ...route }) => {
      void excludedClassifications
      return route
    }),
  }
}

async function decisionNode(decidedOn: string): Promise<string> {
  const permit = await makeApplication(
    handle.db,
    world,
    { state: 'issued' },
    atSuiteTime(d('2027-03-01')),
  )
  const added = await addAdministrativeDecision(
    handle.db,
    world.staff,
    { applicationId: permit.applicationId, occurredOn: d(decidedOn), now: BOARD_FIXTURE_NOW },
    signal,
  )
  if (!added.ok) throw new Error(added.error)
  return added.value.nodeId
}

async function appealApplication(noticeReceivedOn: string): Promise<string> {
  const made = await makeApplication(
    handle.db,
    world,
    {
      values: {
        applicant_name: 'Lee Abbott',
        appellant_interest: 'I own the adjoining lot',
        decision_appealed: 'Zoning permit',
        notice_received_on: noticeReceivedOn,
        decision_date: '2027-04-01',
        grounds: 'The use is not permitted',
      },
    },
    atSuiteTime(d('2027-05-10')),
    'AA',
  )
  return made.applicationId
}

async function fileBoardAppeal(parentId: string, applicationId: string, on: string) {
  return await addAppealNode(
    handle.db,
    world.staff,
    {
      parentId,
      kind: 'board_appeal',
      occurredOn: d(on),
      applicationId,
      appellantName: 'Lee Abbott',
    },
    signal,
    BOARD_FIXTURE_NOW,
  )
}

async function nodeOf(nodeId: string) {
  const [row] = await handle.db.select().from(appealNodes).where(eq(appealNodes.id, nodeId))
  return row
}

async function untimelyOf(nodeId: string): Promise<boolean | undefined> {
  return (await nodeOf(nodeId))?.untimely
}

async function caseOf(appealId: string | null) {
  const [row] = await handle.db
    .select()
    .from(appeals)
    .where(eq(appeals.id, appealId ?? ''))
  return row
}

describe('a Kentucky administrative appeal in the graph', () => {
  it('counts the 30 days from the receipt of notice, not the decision date', async () => {
    const decision = await decisionNode('2027-04-01')
    const appeal = await fileBoardAppeal(
      decision,
      await appealApplication('2027-04-15'),
      '2027-05-10',
    )
    if (!appeal.ok) throw new Error(appeal.error)
    expect(await untimelyOf(appeal.value.nodeId)).toBe(false)
  })

  it('ignores a differing applicant-entered date on a route that does not start from the receipt of notice', async () => {
    const pack = kyWithoutExclusions()
    setActivePackForTest({
      ...pack,
      appealRoutes: pack.appealRoutes.map(({ windowStartsFrom, ...route }) => {
        void windowStartsFrom
        return route
      }),
    })
    const decision = await decisionNode('2027-04-01')
    const appeal = await fileBoardAppeal(
      decision,
      await appealApplication('2027-04-15'),
      '2027-05-10',
    )
    if (!appeal.ok) throw new Error(appeal.error)
    expect(await untimelyOf(appeal.value.nodeId)).toBe(true)
  })

  it('marks a filing more than 30 days after the receipt of notice untimely', async () => {
    const decision = await decisionNode('2027-04-01')
    const appeal = await fileBoardAppeal(
      decision,
      await appealApplication('2027-04-05'),
      '2027-05-10',
    )
    if (!appeal.ok) throw new Error(appeal.error)
    expect(await untimelyOf(appeal.value.nodeId)).toBe(true)
  })

  async function boardVote(
    appealNodeId: string,
    votes: { for: number; against: number },
    outcome = 'approved',
  ) {
    return await addAppealNode(
      handle.db,
      world.staff,
      {
        parentId: appealNodeId,
        kind: 'appeals_decision',
        occurredOn: d('2027-06-10'),
        outcome,
        votes: { ...votes, abstain: 0, recused: 0 },
      },
      signal,
      BOARD_FIXTURE_NOW,
    )
  }

  it('lets the board vote on a filed appeal', async () => {
    const decision = await decisionNode('2027-04-01')
    const appeal = await fileBoardAppeal(
      decision,
      await appealApplication('2027-04-15'),
      '2027-05-10',
    )
    if (!appeal.ok) throw new Error(appeal.error)
    const voted = await boardVote(appeal.value.nodeId, { for: 3, against: 0 })
    if (!voted.ok) throw new Error(voted.error)
    const node = await nodeOf(voted.value.nodeId)
    expect(node).toMatchObject({ kind: 'appeals_decision', outcome: 'approved' })
    expect(await caseOf(node?.appealId ?? null)).toMatchObject({
      lifecycleKey: 'ky.board_appeal',
      state: 'decided',
    })
  })

  it('records a defeated motion to grant as a denial and refuses a grant the vote did not carry', async () => {
    const decision = await decisionNode('2027-04-01')
    const appeal = await fileBoardAppeal(
      decision,
      await appealApplication('2027-04-15'),
      '2027-05-10',
    )
    if (!appeal.ok) throw new Error(appeal.error)
    const lost = { for: 1, against: 3 }
    expect(await boardVote(appeal.value.nodeId, lost)).toEqual({
      ok: false,
      error: 'motion_failed',
    })
    const denied = await boardVote(appeal.value.nodeId, lost, 'denied')
    if (!denied.ok) throw new Error(denied.error)
    expect(await nodeOf(denied.value.nodeId)).toMatchObject({ outcome: 'denied' })
  })

  it('asks for the vote counts', async () => {
    const decision = await decisionNode('2027-04-01')
    const appeal = await fileBoardAppeal(
      decision,
      await appealApplication('2027-04-15'),
      '2027-05-10',
    )
    if (!appeal.ok) throw new Error(appeal.error)
    const voted = await addAppealNode(
      handle.db,
      world.staff,
      {
        parentId: appeal.value.nodeId,
        kind: 'appeals_decision',
        occurredOn: d('2027-06-10'),
        outcome: 'approved',
      },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect(voted).toEqual({ ok: false, error: 'votes_required' })
  })

  it('locks the heard-as application for the vote before writing the decision node', async () => {
    const aa = await appealApplication('2027-04-15')
    const appeal = await fileBoardAppeal(await decisionNode('2027-04-01'), aa, '2027-05-10')
    if (!appeal.ok) throw new Error(appeal.error)
    const race = await voteBesideKeyShare(handle.db, aa, () =>
      boardVote(appeal.value.nodeId, { for: 3, against: 0 }),
    )
    expect(race.statuses, race.failure).toEqual(['fulfilled', 'fulfilled'])
    expect(race.waited).toBe('blocked')
    expect(race.voted).toMatchObject({ ok: true })
  })

  it('starts the Circuit Court window on the heard-as application after the board decides the appeal', async () => {
    const decision = await decisionNode('2027-04-01')
    const aa = await appealApplication('2027-04-15')
    const appeal = await fileBoardAppeal(decision, aa, '2027-05-10')
    if (!appeal.ok) throw new Error(appeal.error)
    const voted = await boardVote(appeal.value.nodeId, { for: 3, against: 0 })
    if (!voted.ok) throw new Error(voted.error)
    const rows = await handle.db.query.clocks.findMany()
    expect(
      rows
        .filter((c) => c.ruleKey === 'ky.appeal.boa_court')
        .map((c) => [c.caseId === aa ? 'AA' : c.caseId, c.status, c.startDate]),
    ).toEqual([['AA', 'running', '2027-06-10']])
  })
})
