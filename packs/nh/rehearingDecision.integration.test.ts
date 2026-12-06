import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordDecision } from '@/features/decisions/recordDecision'
import { BOARD_FIXTURE_NOW, type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { FIXTURE_VOTES, heldZbaHearing } from '@/test/hearingFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { zbaMeetings: ['2027-03-18', '2027-04-15'] })
})
afterEach(async () => {
  await handle.drop()
})

describe('a rehearing outcome on a ZBA application', () => {
  it.each([
    ['rehearing_denied', 'denied'],
    ['rehearing_granted', 'decided'],
  ])('records %s and moves the application to %s', async (outcome, state) => {
    const held = await heldZbaHearing(handle.db, world)
    const result = await recordDecision(
      handle.db,
      world.staff,
      {
        applicationId: held.applicationId,
        hearingId: held.hearingId,
        votedOn: '2027-04-15' as CivilDate,
        outcome: outcome as 'rehearing_denied' | 'rehearing_granted',
        motion: 'Move on the motion for rehearing.',
        votes: FIXTURE_VOTES,
        findings: 'The motion was considered.',
      },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect(result.ok).toBe(true)
    const row = await handle.db.query.applications.findFirst({
      where: (a, { eq }) => eq(a.id, held.applicationId),
    })
    expect(row?.state).toBe(state)
  })
})
