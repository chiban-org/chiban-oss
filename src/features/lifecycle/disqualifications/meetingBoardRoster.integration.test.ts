import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { boardMemberships } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { openHookCase } from '@/test/hookWorld'
import { type LifecycleWorld, move, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_DQ_BOARD_DECIDE } from '@/test/packs/xx/disqualification'
import {
  XX_TWO_BOARD_DQ,
  XX_TWO_BOARD_DQ_TYPE,
  XX_TWO_BOARD_DQ_TYPE_KEY,
} from '@/test/packs/xx/twoBoardDecision'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'
import { recordDisqualification } from './store'

const signal = new AbortController().signal
let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

async function seat(userId: string, boardId: string): Promise<void> {
  await handle.db.insert(boardMemberships).values({
    userId,
    boardId,
    title: 'member',
    termStart: '2026-01-01',
    createdBy: world.admin.userId,
  })
}

async function disqualify(userId: string): Promise<void> {
  const made = await handle.db.transaction((tx) =>
    recordDisqualification(
      tx,
      world.staff,
      {
        case: ref,
        userId,
        ground: 'Related to the applicant',
        kind: 'recused',
        recordedOn: '2027-04-01' as CivilDate,
      },
      signal,
    ),
  )
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `not recorded: ${made.error}`)
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, XX_TWO_BOARD_DQ)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    XX_TWO_BOARD_DQ_TYPE_KEY,
    XX_TWO_BOARD_DQ_TYPE,
  )
  ref = await openHookCase(handle.db, world, '2027-03-02', XX_TWO_BOARD_DQ_TYPE_KEY)
  await move(handle.db, world, ref, 'take_up', {}, '2027-03-05')
  await seat((await staffActor(handle.db, 'staff')).userId, world.reviewPanelId)
  for (let i = 0; i < 3; i += 1) {
    const member = await staffActor(handle.db, 'staff')
    await seat(member.userId, world.landBoardId)
    await disqualify(member.userId)
  }
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('eligible members of the board that voted', () => {
  it('subtracts the disqualified members of the deciding board, not of the first board listed', async () => {
    const voted = await move(
      handle.db,
      world,
      ref,
      XX_DQ_BOARD_DECIDE,
      {
        outcome: 'approve',
        voted_on: '2027-04-10',
        motion: 'Approve the review',
        votes_for: 3,
        votes_against: 1,
        votes_abstain: 0,
        votes_recused: 0,
        body_size: 7,
      },
      '2027-04-10',
      { kind: 'body', boardId: world.landBoardId },
    )
    expect(voted).toMatchObject({ ok: true })
  })
})
