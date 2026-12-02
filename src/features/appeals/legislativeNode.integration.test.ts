import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { appealNodes } from '@/db/schema'
import { linkedNodeFor } from '@/features/appeals/decisionNodes'
import { finality } from '@/features/appeals/finality'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { addOutcomeNodeTx } from '@/features/applications/outcomeNodes'
import { startClocksFor } from '@/features/clocks/startClocks'
import { toGraphNodes } from '@/features/decisions/decisionView'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'
import type { CivilDate } from '@/types/civilDate'

type NodeRow = typeof appealNodes.$inferSelect

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let applicationId: string

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'decided', receivedDate: '2027-01-04', decidedOn: '2027-05-20' },
    new Date('2027-01-04T15:00:00Z'),
    XX_MA_TYPE_KEY,
  )
  applicationId = made.applicationId
  await handle.db.transaction((tx) =>
    addOutcomeNodeTx(
      tx,
      {
        kind: 'legislative_decision',
        applicationId,
        occurredOn: d('2027-05-20'),
        outcome: 'approved',
        createdBy: world.staff.userId,
      },
      signal,
    ),
  )
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the legislative decision node', () => {
  it('opens a court window from a legislative decision node', async () => {
    const [node] = await toGraphNodes(
      handle.db,
      await loadGraphNodeRows(handle.db, applicationId),
      signal,
    )
    expect(node).toMatchObject({
      kindLabel: 'Council decision',
      dateText: 'May 20, 2027',
      outcomeText: 'Approved',
      window: { label: 'Appeal of a map amendment to court', dueText: 'June 21, 2027' },
    })
  })

  it('links no board appeal to a legislative decision', () =>
    expect(
      linkedNodeFor({ kind: 'legislative_decision', linkedPlanningNodeId: null } as NodeRow, {
        kind: 'board_appeal',
      }),
    ).toBeNull())

  it('counts an approving legislative decision as final once its window closes', async () => {
    await handle.db.transaction((tx) =>
      startClocksFor(tx, applicationId, 'final_action_taken', d('2027-05-20'), signal),
    )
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
