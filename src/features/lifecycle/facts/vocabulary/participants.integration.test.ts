import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { caseParticipants, hearings } from '@/db/schema'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { PROBLEM_COPY } from '@/features/lifecycle/vocabulary/caseFacts/index'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { move } from '@/test/lifecycleFixtures'
import {
  XX_QUASI_JUDICIAL_ROUTE,
  XX_STANDING_APPEALS,
} from '@/test/packs/xx/vocabulary/caseFactsAppeals'
import {
  decideAtHearing,
  markHeldByHand,
  markHeldThroughForm,
  openClassAppeal,
  scheduledHearing,
  setupClassWorld,
  submittedReview,
} from '@/test/packs/xx/vocabulary/caseFactsAppealWorld'
import { submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
const UNMET = ["Not yet: the appellant took part in the parent case's hearing or comment period."]
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupClassWorld(handle.db, XX_STANDING_APPEALS)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function recordComments(target: CaseRef, comments: string) {
  return await submitPanelForm(
    handle.db,
    world.staff,
    target,
    'record_comments',
    { opened_on: '2027-01-27', closes_on: '2027-02-10', comments },
    at('2027-02-11'),
  )
}

async function heardAndDecided(): Promise<string> {
  const target = await submittedReview(handle.db, world, '2027-01-04')
  expect(await recordComments(target, 'Casey Lund | 2027-02-03')).toMatchObject({ ok: true })
  const hearingId = await scheduledHearing(handle.db, world, target)
  const held = await markHeldThroughForm(handle.db, world, {
    hearingId,
    participants: 'Robin Vale | oral\nDana Holt | 12 Shore Road | written',
  })
  expect(held).toMatchObject({ ok: true })
  return await decideAtHearing(handle.db, world, target, hearingId)
}

async function acceptBlockedFor(appellantName: string): Promise<string[]> {
  const nodeId = await heardAndDecided()
  const opened = await openClassAppeal(handle.db, world, {
    routeKey: XX_QUASI_JUDICIAL_ROUTE,
    nodeId,
    appellantName,
    filedOn: '2027-04-20',
  })
  if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, String(opened.error))
  const appeal: CaseRef = { kind: 'appeal', id: opened.value.appealId }
  const listed = await availableMoves(handle.db, appeal, world.staff, signal, at('2027-04-20'))
  if (!listed.some((m) => m.transitionKey === 'accept_appeal')) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'accept_appeal is not listed')
  }
  const blocked = await blockedMoves(handle.db, appeal, world.staff, signal, at('2027-04-20'))
  return blocked.find((b) => b.transitionKey === 'accept_appeal')?.reasons ?? []
}

describe('standing read from participation in the parent case', () => {
  it('accepts an appellant who commented in the written period', async () => {
    expect(await acceptBlockedFor('  casey LUND ')).toEqual([])
  })

  it('accepts an appellant who spoke at the hearing', async () => {
    expect(await acceptBlockedFor('Robin Vale')).toEqual([])
  })

  it('does not accept a stranger to the parent case', async () => {
    expect(await acceptBlockedFor('Pat Stranger')).toEqual(UNMET)
  })

  it('refuses a comment dated after the period closes', async () => {
    const target = await submittedReview(handle.db, world, '2027-01-04')
    expect(await recordComments(target, 'Casey Lund | 2027-02-12')).toEqual({
      ok: false,
      error: PROBLEM_COPY.comment_outside_period,
    })
  })

  it('refuses participants the held form cannot read, and leaves the hearing unheld', async () => {
    const target = await submittedReview(handle.db, world, '2027-01-04')
    const hearingId = await scheduledHearing(handle.db, world, target)
    const held = await markHeldThroughForm(handle.db, world, {
      hearingId,
      participants: 'Robin Vale',
    })
    const { PARTICIPANTS_COPY } = await import('@/app/(staff)/staff/boards/hearings/heldFormSchema')
    expect(held).toMatchObject({ ok: false, fieldErrors: { participants: PARTICIPANTS_COPY } })
    const [row] = await handle.db.select().from(hearings).where(eq(hearings.id, hearingId))
    expect(row?.status).toBe('scheduled')
  })

  it('keeps the participants a hearing move carries, tied to that move', async () => {
    const target = await submittedReview(handle.db, world, '2027-01-04')
    const hearingId = await scheduledHearing(handle.db, world, target)
    await markHeldByHand(handle.db, hearingId)
    const lifecycleWorld = { ...world, landBoardId: world.reviewPanelId }
    const moved = await move(
      handle.db,
      lifecycleWorld,
      target,
      'record_hearing',
      { hearing_id: hearingId, participants: 'Robin Vale | 4 Elm Street | oral' },
      '2027-04-15',
    )
    if (!moved.ok) throw new AppError(ErrorIds.DB_INVARIANT, String(moved.error))
    const rows = await handle.db
      .select()
      .from(caseParticipants)
      .where(eq(caseParticipants.caseId, target.id))
    expect(rows).toEqual([
      expect.objectContaining({
        name: 'Robin Vale',
        address: '4 Elm Street',
        mode: 'oral',
        source: 'hearing',
        sourceTransitionId: moved.value.transitionId,
        participatedOn: '2027-04-15',
      }),
    ])
  })
})
