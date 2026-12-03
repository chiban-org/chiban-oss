import { afterEach, describe, expect, it } from 'vitest'
import {
  loadAdministrativeAppeals,
  recordAdministrativeDecision,
} from '@/features/appeals/adminAppeals'
import { addAppealNode } from '@/features/appeals/graph'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { townAppealRightsFromRoutes } from '@/features/decisions/appealRights'
import { toGraphNodes } from '@/features/decisions/decisionView'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeApplication } from '@/test/applicationFixtures'
import { BOARD_FIXTURE_NOW, type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_TOWN_SET_APPEAL_WINDOW } from '@/test/packs/xx/settingVariants'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const VARIANCE = 'xx.board_variance'
const BUILDING = 'xx.building_permit'
let handle: TestDb
let world: BoardWorld

function excluding(classifications: string[]): StatePack {
  return {
    ...XX_TOWN_SET_APPEAL_WINDOW,
    appealRoutes: XX_TOWN_SET_APPEAL_WINDOW.appealRoutes.map((r) => ({
      ...r,
      excludedClassifications: classifications,
    })),
  }
}

async function setup(pack: StatePack) {
  setActivePackForTest(pack)
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { pack, classificationKey: VARIANCE })
}

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function decision(): Promise<{ nodeId: string; number: string; applicationId: string }> {
  const permit = await makeApplication(handle.db, world, { state: 'issued' })
  const result = await recordAdministrativeDecision(
    handle.db,
    world.staff,
    { applicationNumber: permit.number, occurredOn: d('2027-03-03'), now: BOARD_FIXTURE_NOW },
    signal,
  )
  if (!result.ok) throw new Error(result.error)
  return { nodeId: result.value.nodeId, number: permit.number, applicationId: permit.applicationId }
}

async function observed() {
  const { nodeId, number, applicationId } = await decision()
  const lines = await loadAdministrativeAppeals(handle.db, world.staff, signal)
  const graph = await toGraphNodes(
    handle.db,
    await loadGraphNodeRows(handle.db, applicationId),
    signal,
  )
  const appeal = await addAppealNode(
    handle.db,
    world.staff,
    {
      parentId: nodeId,
      kind: 'board_appeal',
      occurredOn: d('2027-03-10'),
      appellantName: 'Lee Abbott',
    },
    signal,
    BOARD_FIXTURE_NOW,
  )
  return {
    status: lines?.find((l) => l.applicationNumber === number)?.statusText,
    window: graph[0]?.window?.dueText ?? null,
    appealed: appeal.ok ? 'added' : appeal.error,
  }
}

describe('an appeal route that excludes classifications', () => {
  it('offers no board appeal and shows no window on a decision of an excluded classification', async () => {
    await setup(excluding([BUILDING]))
    expect(await observed()).toEqual({
      status: 'Not appealed.',
      window: null,
      appealed: 'route_not_allowed',
    })
  })

  it('keeps the route and its window for a classification it does not name', async () => {
    await setup(excluding(['xx.nowhere']))
    expect(await observed()).toEqual({
      status: 'Not appealed. The appeal window ends March 23, 2027.',
      window: 'March 23, 2027',
      appealed: 'added',
    })
  })

  it('still states the route where no application is concerned', async () => {
    await setup(excluding([BUILDING]))
    const decisionWithoutApplication = {
      kind: 'administrative_decision',
      outcome: null,
      significant: null,
    } as const
    expect(await townAppealRightsFromRoutes(handle.db, decisionWithoutApplication, signal)).toBe(
      'Appeal of an administrative decision: within 20 days after the vote (Vellmora Permit Act 22).',
    )
    expect(
      await townAppealRightsFromRoutes(
        handle.db,
        { ...decisionWithoutApplication, classification: BUILDING },
        signal,
      ),
    ).toBe('')
  })
})
