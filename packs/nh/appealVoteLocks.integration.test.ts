import '@/test/panelForm'
import { issuedNhBuildingPermit } from '@packs/nh/appealWorld.fixtures'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { appealNodes, clocks } from '@/db/schema'
import { recordAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { type AddNodeInput, addAppealNode } from '@/features/appeals/graph'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { decidedZba } from '@/test/hearingFixtures'
import { permitRow } from '@/test/issuanceAppealWorld'
import { voteBesideKeyShare } from '@/test/keyShareRace'
import { makeTestStore } from '@/test/objectStore'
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

async function windowsOf(applicationId: string): Promise<string[]> {
  return (await handle.db.select().from(clocks).where(clocksOfApplication(applicationId))).map(
    (c) => `${c.ruleKey} ${c.startDate} ${c.status}`,
  )
}

async function reheardVariance() {
  const store = (await makeTestStore()).store
  const variance = await decidedZba(handle.db, world, store, { documents: false })
  const [decision] = await handle.db
    .select({ id: appealNodes.id })
    .from(appealNodes)
    .where(
      and(
        eq(appealNodes.applicationId, variance.applicationId),
        eq(appealNodes.kind, 'appeals_decision'),
      ),
    )
  const motion = await added({
    parentId: decision?.id ?? '',
    kind: 'rehearing_motion',
    occurredOn: '2027-04-20',
  })
  return { applicationId: variance.applicationId, motion }
}

describe('NH board votes on a motion for rehearing', () => {
  it('lock the decided application for a denial before writing the outcome node', async () => {
    const { applicationId, motion } = await reheardVariance()
    await voteBesideShareOf(applicationId, () =>
      addNode({
        parentId: motion,
        kind: 'rehearing_outcome',
        occurredOn: '2027-05-05',
        outcome: 'denied',
      }),
    )
    expect(await windowsOf(applicationId)).toContain('nh.appeal.zba_court 2027-05-05 running')
  })
})

describe('an NH board decision after a granted rehearing', () => {
  it('locks the decided application before writing the decision node', async () => {
    const { applicationId, motion } = await reheardVariance()
    const granted = await added({
      parentId: motion,
      kind: 'rehearing_outcome',
      occurredOn: '2027-05-05',
      outcome: 'granted',
    })
    await voteBesideShareOf(applicationId, () =>
      addNode({
        parentId: granted,
        kind: 'appeals_decision',
        occurredOn: '2027-06-10',
        outcome: 'denied',
      }),
    )
    expect(await windowsOf(applicationId)).toContain('nh.appeal.zba_rehearing 2027-06-10 running')
  })
})
