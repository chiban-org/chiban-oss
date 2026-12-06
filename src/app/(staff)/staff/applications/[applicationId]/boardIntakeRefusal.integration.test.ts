import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applications, completenessVotes } from '@/db/schema'
import { setAcceptanceMeeting } from '@/features/boards/acceptance'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_BOARD_REFUSAL_AT_VOTE } from '@/test/packs/xx/boardRefusalAtVote'
import { XX_SITE_PLAN_KEY } from '@/test/packs/xx/intakeLifecycles'
import { postAction, submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
const TYPE = 'SP'
const NOW = at('2027-03-24')
const REASON = 'The drainage report is missing.'

let handle: TestDb
let world: AppLifecycleWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_BOARD_REFUSAL_AT_VOTE)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE,
    boardTypeBody(XX_SITE_PLAN_KEY, TYPE, TYPE, {}, XX_BOARD_REFUSAL_AT_VOTE),
  )
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function submitted(): Promise<CaseRef> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'submitted', receivedDate: '2027-03-02' },
    at('2027-03-02'),
    TYPE,
  )
  return { kind: 'application', id: made.applicationId }
}

async function meetingOn(date: string): Promise<string> {
  const boardId = await boardIdOf(handle.db, 'land_board')
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq: equals }) => and(equals(m.meetingDate, date), equals(m.boardId, boardId)),
  })
  return rows[0]?.id ?? ''
}

async function rowOf(target: CaseRef) {
  const [row] = await handle.db
    .select({ state: applications.state, closureReason: applications.closureReason })
    .from(applications)
    .where(eq(applications.id, target.id))
  return row
}

describe('a board application refused at intake', () => {
  it('points the panel at the completeness vote', async () => {
    const target = await submitted()
    const panel = await loadCasePanel(handle.db, target, world.admin, signal, NOW)
    expect(panel?.moves.find((m) => m.transitionKey === 'refuse_at_intake')?.form).toBe(
      'board_acceptance',
    )
  })

  it('refuses the generic form and records no denial', async () => {
    const target = await submitted()
    const sent = await submitPanelForm(
      handle.db,
      world.admin,
      target,
      'refuse_at_intake',
      { acted_on: '2027-03-24', note: REASON },
      NOW,
    )
    expect(sent).toMatchObject({ ok: false, error: expect.stringContaining('completeness vote') })
    expect(await caseTransitionsFor(handle.db, target)).toEqual([])
    expect(await rowOf(target)).toEqual({ state: 'submitted', closureReason: null })
  })

  it('denies it through the completeness vote with the meeting, vote and reason', async () => {
    const target = await submitted()
    const meetingId = await meetingOn('2027-03-24')
    await setAcceptanceMeeting(
      handle.db,
      world.staff,
      { applicationId: target.id, meetingId },
      signal,
    )
    const { completenessVoteAction } = await import('@/app/(staff)/staff/boards/actions')
    const sent = await postAction(
      handle.db,
      world.admin,
      completenessVoteAction,
      {
        applicationId: target.id,
        meetingId,
        votedOn: '2027-03-24',
        outcome: 'not_accepted',
        reason: REASON,
      },
      NOW,
    )
    expect(sent).toMatchObject({ ok: true })
    expect(await rowOf(target)).toEqual({
      state: 'denied',
      closureReason: 'not_accepted_incomplete',
    })
    const votes = await handle.db
      .select({ meetingId: completenessVotes.meetingId, reason: completenessVotes.reason })
      .from(completenessVotes)
      .where(eq(completenessVotes.applicationId, target.id))
    expect(votes).toEqual([{ meetingId, reason: REASON }])
  })
})
