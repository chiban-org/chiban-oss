import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addAppealNode } from '@/features/appeals/graph'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { setActivePackForTest } from '@/features/packs/registry'
import { BOARD_FIXTURE_NOW, type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  approvedLastSubdivision,
  BOA_MEETINGS,
  decidedBoa,
  publishBoardOfAppealsTypes,
} from '@/test/maineBoardOfAppealsFixtures'
import {
  acceptAtMeeting,
  clocksOf,
  publishSubdivisionType,
  receivedSubdivision,
} from '@/test/maineSubdivisionFixtures'
import type { CivilDate } from '@/types/civilDate'
import { ME_PACK } from './index'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { zbaMeetings: BOA_MEETINGS })
  setActivePackForTest(ME_PACK)
  await publishBoardOfAppealsTypes(handle.db, world)
  await publishSubdivisionType(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function nodeOf(applicationId: string, kind: string) {
  const rows = await loadGraphNodeRows(handle.db, applicationId)
  const node = rows.filter((n) => n.kind === kind).at(-1)
  if (node === undefined) throw new Error(`no ${kind} node`)
  return node
}

async function step(
  parentId: string,
  kind: 'rehearing_motion' | 'rehearing_outcome' | 'court_petition',
  on: string,
  outcome?: string,
) {
  const added = await addAppealNode(
    handle.db,
    world.staff,
    {
      parentId,
      kind,
      occurredOn: d(on),
      appellantName: 'Fernhollow Lake Association',
      ...(outcome === undefined ? {} : { outcome }),
    },
    signal,
    BOARD_FIXTURE_NOW,
  )
  if (!added.ok) throw new Error(`${kind}: ${added.error}`)
  const nodes = await handle.db.query.appealNodes.findMany({
    where: (n, { eq: same }) => same(n.id, added.value.nodeId),
  })
  return nodes[0]
}

async function reconsideredOnPlanningLastProject(outcome: 'granted' | 'denied') {
  const variance = await decidedBoa(handle.db, world)
  const subdivision = await receivedSubdivision(handle.db, world, 'not_within')
  await acceptAtMeeting(handle.db, world, subdivision)
  await approvedLastSubdivision(handle.db, world, subdivision, '2027-04-28')
  const decision = await nodeOf(variance.applicationId, 'appeals_decision')
  const motion = await step(decision.id, 'rehearing_motion', '2027-04-20')
  await step(motion?.id ?? '', 'rehearing_outcome', '2027-05-05', outcome)
  return variance.applicationId
}

describe('a Board of Appeals decision on a project the planning board approved last', () => {
  it('supersedes the longer court windows once the board reconsiders', async () => {
    const applicationId = await reconsideredOnPlanningLastProject('granted')
    expect(await clocksOf(handle.db, applicationId, 'me.appeal.board_court_final')).toEqual([])
    expect(
      await clocksOf(handle.db, applicationId, 'me.appeal.boa_court_after_planning_board'),
    ).toMatchObject([{ status: 'superseded', startDate: '2027-04-28' }])
    expect(await clocksOf(handle.db, applicationId, 'me.appeal.boa_court')).toMatchObject([
      { status: 'superseded', startDate: '2027-04-15' },
    ])
  })
})
