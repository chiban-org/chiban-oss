import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { appealNodes } from '@/db/schema'
import { linkedNodeFor } from '@/features/appeals/decisionNodes'
import { finality } from '@/features/appeals/finality'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { toGraphNodes } from '@/features/decisions/decisionView'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { adopt } from '@/test/mapAmendmentMoves'
import { nodesWithIds } from '@/test/mapAmendmentReads'
import {
  clockRows,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

type NodeRow = typeof appealNodes.$inferSelect

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let applicationId: string
let moveId: string

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  applicationId = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, applicationId)
  await recommend(handle.db, world, applicationId, hearingId)
  await transmit(handle.db, world, applicationId)
  const adopted = await adopt(handle.db, world, applicationId, { votedOn: '2027-05-20' })
  if (!adopted.ok) throw new Error(`adopt: ${adopted.error}`)
  moveId = adopted.value.transitionId
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the legislative decision node', () => {
  it('opens a court window from a legislative decision node written by the final action', async () => {
    const [node] = await nodesWithIds(handle.db, applicationId)
    expect(node).toMatchObject({ kind: 'legislative_decision', caseTransitionId: moveId })
    expect(await clockRows(handle.db, applicationId, 'xx.appeal.map_court')).toMatchObject([
      { startDate: '2027-05-20', currentDue: '2027-06-21' },
    ])
    const [shown] = await toGraphNodes(
      handle.db,
      await loadGraphNodeRows(handle.db, applicationId),
      signal,
    )
    expect(shown).toMatchObject({
      kindLabel: 'Council decision',
      dateText: 'May 20, 2027',
      outcomeText: 'Approved',
      window: { label: 'Court appeal of a map amendment', dueText: 'June 21, 2027' },
    })
  })

  it('links no board appeal to a legislative decision', () =>
    expect(
      linkedNodeFor({ kind: 'legislative_decision', linkedPlanningNodeId: null } as NodeRow, {
        kind: 'board_appeal',
      }),
    ).toBeNull())

  it('counts an approving legislative decision as final once its window closes', async () => {
    expect(await finality(handle.db, applicationId, d('2027-06-21'), signal)).toMatchObject({
      final: false,
      appealPeriodEndsOn: '2027-06-21',
    })
    expect(await finality(handle.db, applicationId, d('2027-06-22'), signal)).toMatchObject({
      final: true,
      finalOn: '2027-05-20',
    })
  })
})
