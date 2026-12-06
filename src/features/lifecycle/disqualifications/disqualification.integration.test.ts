import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { boardMemberships, users } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { openHookCase } from '@/test/hookWorld'
import {
  at16,
  type LifecycleWorld,
  move,
  moveBy,
  setupLifecycleWorld,
} from '@/test/lifecycleFixtures'
import {
  XX_DISQUALIFICATION,
  XX_DQ_BOARD_DECIDE,
  XX_DQ_STAFF_DECIDE,
  XX_DQ_TYPE,
  XX_DQ_TYPE_KEY,
} from '@/test/packs/xx/disqualification'
import { submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'
import { recordDisqualification, withdrawDisqualification } from './store'

const signal = new AbortController().signal
const GROUND = 'Owns an abutting lot'
const OFFICIAL_BLOCK = `You are disqualified on this case: ${GROUND}. Another official decides it.`
let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef
let official: Actor
let clerk: Actor
let supervisor: Actor

async function disqualify(userId: string, on: string, ground = GROUND): Promise<string> {
  const made = await handle.db.transaction((tx) =>
    recordDisqualification(
      tx,
      world.staff,
      { case: ref, userId, ground, kind: 'recused', recordedOn: on as CivilDate },
      signal,
    ),
  )
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `not recorded: ${made.error}`)
  return made.value.id
}

async function lastUsers(count: number): Promise<string[]> {
  return (await handle.db.select({ id: users.id }).from(users)).slice(-count).map((u) => u.id)
}

async function seatOnLandBoard(userIds: string[]): Promise<void> {
  for (const userId of userIds) {
    await handle.db.insert(boardMemberships).values({
      userId,
      boardId: world.landBoardId,
      title: 'member',
      termStart: '2026-01-01',
      createdBy: world.admin.userId,
    })
  }
}

async function disqualifyAll(userIds: string[], on: string): Promise<void> {
  for (const id of userIds) await disqualify(id, on, 'Related to the applicant')
}

async function disqualifyMembers(count: number, on: string): Promise<void> {
  const people = await lastUsers(count)
  await seatOnLandBoard(people)
  await disqualifyAll(people, on)
}

const decideAs = (actor: Actor, on: string) =>
  moveBy(
    handle.db,
    world,
    { recordedBy: actor, decidedBy: { kind: 'person', userId: actor.userId } },
    { ref, transitionKey: XX_DQ_STAFF_DECIDE, payload: { outcome: 'approve' }, effectiveOn: on },
  )

const boardVote = (counts: { votesFor: number; votesAgainst: number }, on: string) =>
  move(
    handle.db,
    world,
    ref,
    XX_DQ_BOARD_DECIDE,
    {
      outcome: 'approve',
      voted_on: on,
      motion: 'Approve the review',
      votes_for: counts.votesFor,
      votes_against: counts.votesAgainst,
      votes_abstain: 0,
      votes_recused: 0,
      body_size: 7,
    },
    on,
  )

async function lastMove() {
  return (await caseTransitionsFor(handle.db, ref)).at(-1)
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, XX_DISQUALIFICATION)
  await saveAndPublish(handle.db, world.admin, 'application_type', XX_DQ_TYPE_KEY, XX_DQ_TYPE)
  ref = await openHookCase(handle.db, world, '2027-03-02', XX_DQ_TYPE_KEY)
  official = await staffActor(handle.db, 'staff')
  clerk = await staffActor(handle.db, 'staff')
  supervisor = await staffActor(handle.db, 'staff')
  await move(handle.db, world, ref, 'take_up', {}, '2027-03-05')
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('disqualified deciders', () => {
  it('refuses a decision by a disqualified official and keeps the case unchanged', async () => {
    await disqualify(official.userId, '2027-04-01')
    const refused = await decideAs(official, '2027-04-10')
    expect(refused.ok ? null : refused.error).toBe('forbidden')
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'in_review' })
  })

  it('lets a clerk record the decision of another official through the form', async () => {
    await disqualify(official.userId, '2027-04-01')
    const sent = await submitPanelForm(
      handle.db,
      clerk,
      ref,
      XX_DQ_STAFF_DECIDE,
      { acted_on: '2027-04-10', outcome: 'approve' },
      at16('2027-04-10'),
      { decidedBy: supervisor.userId },
    )
    expect(sent).toMatchObject({ ok: true })
    expect(await lastMove()).toMatchObject({
      decidedBy: { kind: 'person', userId: supervisor.userId },
      recordedBy: clerk.userId,
    })
    expect((await lastMove())?.payload).not.toHaveProperty('decidedBy')
  })

  it('refuses a disqualified decider chosen in the form', async () => {
    await disqualify(official.userId, '2027-04-01')
    const sent = await submitPanelForm(
      handle.db,
      clerk,
      ref,
      XX_DQ_STAFF_DECIDE,
      { acted_on: '2027-04-10', outcome: 'approve' },
      at16('2027-04-10'),
      { decidedBy: official.userId },
    )
    expect(sent).toEqual({
      ok: false,
      error: expect.any(String),
      fieldErrors: { decidedBy: expect.any(String) },
    })
  })

  it('allows the decision again once the disqualification is withdrawn', async () => {
    const id = await disqualify(official.userId, '2027-04-01')
    await handle.db.transaction((tx) =>
      withdrawDisqualification(tx, world.staff, id, '2027-04-05' as CivilDate, signal),
    )
    expect((await decideAs(official, '2027-04-10')).ok).toBe(true)
  })

  it('passes a 3 to 1 vote on a seven-seat board with three disqualified members', async () => {
    await disqualifyMembers(3, '2027-04-01')
    expect((await boardVote({ votesFor: 3, votesAgainst: 1 }, '2027-04-10')).ok).toBe(true)
  })

  it('keeps the count when the disqualified people hold no seat on the board', async () => {
    await disqualifyAll(await lastUsers(3), '2027-04-01')
    const refused = await boardVote({ votesFor: 3, votesAgainst: 1 }, '2027-04-10')
    expect(refused.ok ? null : refused.error).toBe('payload_invalid')
  })

  it('subtracts every disqualified person when the board keeps no roster', async () => {
    await handle.db.delete(boardMemberships).where(eq(boardMemberships.boardId, world.landBoardId))
    await disqualifyAll(await lastUsers(3), '2027-04-01')
    expect((await boardVote({ votesFor: 3, votesAgainst: 1 }, '2027-04-10')).ok).toBe(true)
  })

  it('refuses a 3 to 1 vote on a seven-seat board when no member is disqualified', async () => {
    const refused = await boardVote({ votesFor: 3, votesAgainst: 1 }, '2027-04-10')
    expect(refused.ok ? null : refused.error).toBe('payload_invalid')
  })

  it('explains the block to the disqualified official', async () => {
    await disqualify(official.userId, '2027-04-01')
    const blocked = await blockedMoves(handle.db, ref, official, signal, at16('2027-04-10'))
    expect(blocked.find((b) => b.transitionKey === XX_DQ_STAFF_DECIDE)?.reasons).toEqual([
      OFFICIAL_BLOCK,
    ])
  })
})
