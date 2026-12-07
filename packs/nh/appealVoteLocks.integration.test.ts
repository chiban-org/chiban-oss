import '@/test/panelForm'
import { issuedNhBuildingPermit } from '@packs/nh/appealWorld.fixtures'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { appealNodes } from '@/db/schema'
import { recordAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { type AddNodeInput, addAppealNode } from '@/features/appeals/graph'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { permitRow } from '@/test/issuanceAppealWorld'
import { voteBesideKeyShare } from '@/test/keyShareRace'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(null)
  world = await setupBoardWorld(handle.db, { zbaMeetings: ['2027-04-15'] })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function addNode(input: Omit<AddNodeInput, 'occurredOn'> & { occurredOn: string }) {
  return addAppealNode(
    handle.db,
    world.staff,
    { ...input, occurredOn: input.occurredOn as CivilDate },
    signal,
    at(input.occurredOn),
  )
}

async function added(input: Omit<AddNodeInput, 'occurredOn'> & { occurredOn: string }) {
  const result = await addNode(input)
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, `${input.kind}: ${result.error}`)
  return result.value.nodeId
}

async function voteBesideShareOf(applicationId: string, vote: () => Promise<unknown>) {
  const race = await voteBesideKeyShare(handle.db, applicationId, vote)
  expect(race.statuses, race.failure).toEqual(['fulfilled', 'fulfilled'])
  expect(race.waited).toBe('blocked')
  expect(race.voted).toMatchObject({ ok: true })
}

describe('NH board votes on an appeal', () => {
  it('lock the appealed permit for the vote before writing the decision node', async () => {
    const permit = await issuedNhBuildingPermit(handle.db, world)
    const decision = await recordAdministrativeDecision(
      handle.db,
      world.staff,
      {
        applicationNumber: (await permitRow(handle.db, permit))?.number ?? '',
        occurredOn: '2027-03-20' as CivilDate,
        now: at('2027-03-20'),
      },
      signal,
    )
    if (!decision.ok) throw new AppError(ErrorIds.DB_INVARIANT, decision.error)
    const appeal = await added({
      parentId: decision.value.nodeId,
      kind: 'board_appeal',
      occurredOn: '2027-04-05',
    })
    await voteBesideShareOf(permit, () =>
      addNode({
        parentId: appeal,
        kind: 'appeals_decision',
        occurredOn: '2027-05-10',
        outcome: 'denied',
      }),
    )
  })
})
