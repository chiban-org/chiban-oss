import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications, feeAssessments } from '@/db/schema'
import { terminateForUnpaidNoticeCosts } from '@/features/abutters/noticeCosts'
import { setAcceptanceMeeting } from '@/features/boards/acceptance'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { boardIdOf, boardTypeBody, scheduleMeetings } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { makeTestStore } from '@/test/objectStore'
import {
  XX_INTAKE_LIFECYCLES,
  XX_REVIEW_HEARING_KEY,
  XX_SITE_PLAN_KEY,
} from '@/test/packs/xx/intakeLifecycles'
import { postAction, submitPanelForm } from '@/test/panelForm'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const signal = new AbortController().signal
const SITE_TYPE = 'SP'
const REVIEW_TYPE = 'RV'
const REASON = 'The shed sits inside the ten foot side setback.'
const VOTES = [
  'Avery Stone: for',
  'Robin Vale: for',
  'Morgan Reed: for',
  'Casey Lund: for',
  'Drew Hale: against',
].join('\n')

let handle: TestDb
let world: AppLifecycleWorld
const ref = (id: string): CaseRef => ({ kind: 'application', id })

beforeEach(async () => {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db, XX_INTAKE_LIFECYCLES)
  const types: [string, string][] = [
    [SITE_TYPE, XX_SITE_PLAN_KEY],
    [REVIEW_TYPE, XX_REVIEW_HEARING_KEY],
  ]
  for (const [key, classification] of types) {
    await saveAndPublish(
      handle.db,
      world.admin,
      'application_type',
      key,
      boardTypeBody(classification, key, key, {}, XX_INTAKE_LIFECYCLES),
    )
  }
  await scheduleMeetings(handle.db, world.staff, 'appeals', ['2027-04-15'])
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function newCase(typeKey: string, state: string, patch: Record<string, unknown> = {}) {
  const made = await makeApplication(
    handle.db,
    world,
    { state, receivedDate: '2027-03-02', ...patch },
    at('2027-03-02'),
    typeKey,
  )
  return ref(made.applicationId)
}

async function filedPermit() {
  const made = await makeApplication(handle.db, world, {}, at('2027-03-02'), 'BP')
  await fileApplication(handle.db, world, made.applicationId, '2027-03-02')
  return ref(made.applicationId)
}

async function rowOf(target: CaseRef) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
  return row
}

const movesOf = (target: CaseRef) => caseTransitionsFor(handle.db, target)
const eventsOf = (target: CaseRef) => caseEventsFor(handle.db, target)

async function lastMove(target: CaseRef) {
  return (await movesOf(target)).at(-1)
}

async function clockRows(target: CaseRef, ruleKey: string) {
  return (await clocksForCase(handle.db, target)).filter((c) => c.ruleKey === ruleKey)
}

async function meetingOn(date: string, kind: 'land_board' | 'review_panel') {
  const boardId = await boardIdOf(handle.db, kind)
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq: equals }) => and(equals(m.meetingDate, date), equals(m.boardId, boardId)),
  })
  return rows[0]?.id ?? ''
}

async function completenessVote(target: CaseRef, day: string) {
  const meetingId = await meetingOn('2027-03-24', 'land_board')
  await setAcceptanceMeeting(
    handle.db,
    world.staff,
    { applicationId: target.id, meetingId },
    signal,
  )
  const { completenessVoteAction } = await import('@/app/(staff)/staff/boards/actions')
  return await postAction(
    handle.db,
    world.staff,
    completenessVoteAction,
    { applicationId: target.id, meetingId, votedOn: day, outcome: 'accepted' },
    at(day),
  )
}

async function openHearing(target: CaseRef, day: string) {
  const { scheduleHearingAction } = await import('@/app/(staff)/staff/boards/hearings/actions')
  return await postAction(
    handle.db,
    world.staff,
    scheduleHearingAction,
    {
      applicationId: target.id,
      meetingId: await meetingOn('2027-04-15', 'review_panel'),
      kind: 'public_hearing',
    },
    at(day),
  )
}

async function decideByBoard(target: CaseRef, outcome: string, votedOn: string) {
  const { recordDecisionWithoutHearingAction } = await import(
    '@/app/(staff)/staff/boards/hearings/decisionActions'
  )
  return await postAction(
    handle.db,
    world.staff,
    recordDecisionWithoutHearingAction,
    {
      applicationId: target.id,
      meetingId: await meetingOn('2027-04-14', 'land_board'),
      votedOn,
      outcome,
      motion: 'Move to approve with the stated condition.',
      votes: VOTES,
      findings: 'The proposal meets each criterion of the ordinance.',
      conditions: 'Plant a hedge along the east line.',
    },
    at(votedOn),
  )
}

async function decideByStaff(target: CaseRef, to: string, day: string) {
  const { transitionAction } = await import(
    '@/app/(staff)/staff/applications/[applicationId]/actions'
  )
  const row = await rowOf(target)
  return await postAction(
    handle.db,
    world.staff,
    transitionAction,
    {
      applicationId: target.id,
      to,
      expectedRowVersion: String(row?.rowVersion ?? 0),
      reason: REASON,
    },
    at(day),
  )
}

async function sendIncompleteNotice(target: CaseRef, day: string) {
  const { sendIncompleteNoticeAction } = await import(
    '@/app/(staff)/staff/applications/[applicationId]/incompleteNoticeActions'
  )
  return await postAction(
    handle.db,
    world.staff,
    sendIncompleteNoticeAction,
    { applicationId: target.id, reason: 'The site plan is missing.' },
    at(day),
  )
}

async function refuseForNoticeCosts(target: CaseRef, day: string) {
  await handle.db.insert(feeAssessments).values({
    applicationId: target.id,
    stage: 'at_notice',
    sequence: 1,
    scheduleVersionId: randomUUID(),
    computation: {
      lines: [{ code: 'notice_mail', label: 'Mailed notice', amount: { value: 5000 } }],
    },
    totalCents: 5000,
    assessedBy: 'test',
  })
  const row = await rowOf(target)
  expect(row?.state).toBeDefined()
  return await terminateForUnpaidNoticeCosts(
    handle.db,
    world.staff,
    { applicationId: target.id, reason: 'Notice costs not paid within the period' },
    signal,
    at(day),
  )
}

async function caseRowIsFree(target: CaseRef): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${target.id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

describe('intake and decision callers on a pinned case', () => {
  it('accepts a board case on the completeness vote and starts the accepted clocks once', async () => {
    const boardCase = await newCase(SITE_TYPE, 'submitted')
    expect(await completenessVote(boardCase, '2027-03-24')).toMatchObject({ ok: true })
    expect(await rowOf(boardCase)).toMatchObject({ state: 'under_review', stateCategory: 'open' })
    expect(
      (await eventsOf(boardCase)).filter((e) => e.key === 'application_accepted'),
    ).toHaveLength(1)
  })

  it('opens the hearing of a case accepted by hearing', async () => {
    const hearingCase = await newCase(REVIEW_TYPE, 'submitted')
    expect(await openHearing(hearingCase, '2027-03-09')).toMatchObject({ ok: true })
    expect(await movesOf(hearingCase)).toEqual([
      expect.objectContaining({ transitionKey: 'open_hearing' }),
    ])
  })

  it('records a board decision as a body vote with the vote facts', async () => {
    const boardCase = await newCase(SITE_TYPE, 'under_review', { completedDate: '2027-03-24' })
    expect(await decideByBoard(boardCase, 'approved_with_conditions', '2027-04-14')).toMatchObject({
      ok: true,
    })
    expect(await lastMove(boardCase)).toMatchObject({
      transitionKey: 'decide',
      outcome: 'approved_with_conditions',
      decidedBy: { kind: 'body' },
      payload: expect.objectContaining({ votes_for: 4, votes_against: 1 }),
    })
    expect((await eventsOf(boardCase)).map((e) => e.key)).toContain('board_vote')
  })

  it('records a staff decision as the decide move', async () => {
    const permit = await newCase('BP', 'under_review')
    expect(await decideByStaff(permit, 'denied', '2027-04-13')).toMatchObject({ ok: true })
    expect(await rowOf(permit)).toMatchObject({
      state: 'denied',
      stateCategory: 'closed_denied',
      decidedOn: '2027-04-13',
    })
    expect(await lastMove(permit)).toMatchObject({ transitionKey: 'decide', outcome: 'denied' })
  })

  it('denies for unpaid notice costs by the refuse move', async () => {
    const boardCase = await newCase(SITE_TYPE, 'submitted')
    expect(await refuseForNoticeCosts(boardCase, '2027-03-20')).toMatchObject({ ok: true })
    expect(await lastMove(boardCase)).toMatchObject({ transitionKey: 'refuse_at_intake' })
    expect(await rowOf(boardCase)).toMatchObject({ closureReason: 'notice_costs_unpaid' })
  })

  it('records a notice of incompleteness as a move that meets the completeness clock', async () => {
    const permit = await filedPermit()
    expect(await sendIncompleteNotice(permit, '2027-03-05')).toMatchObject({ ok: true })
    expect(await lastMove(permit)).toMatchObject({ transitionKey: 'notify_incomplete' })
    expect(await clockRows(permit, 'xx.bp.completeness')).toEqual([
      expect.objectContaining({ status: 'met' }),
    ])
  })

  it('refuses the notice of incompleteness from the generic panel form, which writes no letter', async () => {
    const permit = await filedPermit()
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      permit,
      'notify_incomplete',
      { sent_on: '2027-03-05' },
      at('2027-03-05'),
    )
    expect(sent).toMatchObject({ ok: false, error: expect.stringContaining('Completeness panel') })
    expect(await clockRows(permit, 'xx.bp.completeness')).toEqual([
      expect.objectContaining({ status: 'running' }),
    ])
  })

  it('takes the closure lock before the case row when sending a notice of incompleteness', async () => {
    const permit = await filedPermit()
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = sendIncompleteNotice(permit, '2027-03-05')
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree(permit)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
