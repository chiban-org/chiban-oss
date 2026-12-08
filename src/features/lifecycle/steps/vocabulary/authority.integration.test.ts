import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { determinationAnswers } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { scheduleMeeting } from '@/features/boards/meetings'
import {
  hearingBoardByFact,
  holdsResolvedHearingAuthority,
} from '@/features/hearings/hearingAuthority'
import { scheduleHearing } from '@/features/hearings/hearings'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_COMBINED_KEY,
  XX_COMBINED_PACK,
  XX_COMBINED_TYPE_KEY,
  XX_USE_VARIANCE,
} from '@/test/packs/xx/vocabulary/linksAuthority'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import { resolveAuthority } from './authority'

const signal = new AbortController().signal
const VOTES = ['Avery Stone: for', 'Robin Vale: for', 'Morgan Reed: for'].join('\n')

let handle: TestDb
let world: AppLifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_COMBINED_PACK)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    XX_COMBINED_TYPE_KEY,
    boardTypeBody(
      XX_COMBINED_KEY,
      XX_COMBINED_TYPE_KEY,
      XX_COMBINED_TYPE_KEY,
      {},
      XX_COMBINED_PACK,
    ),
  )
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'under_review', receivedDate: '2027-03-02', completedDate: '2027-03-24' },
    at('2027-03-02'),
    XX_COMBINED_TYPE_KEY,
  )
  ref = { kind: 'application', id: made.applicationId }
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function recordVariance(answer: 'needed' | 'not_needed') {
  await handle.db.insert(determinationAnswers).values({
    applicationId: ref.id,
    determinationKey: XX_USE_VARIANCE,
    answer,
    determinedOn: '2027-03-25',
    determinedBy: world.staff.userId,
  })
}

async function resolved(): Promise<string | null> {
  const lifecycle = pinnedLifecycle(loadPack(), XX_COMBINED_KEY, 1)
  const facts = await loadFactContext(handle.db, ref, signal, {}, at('2027-04-14'))
  return resolveAuthority(stateOf(lifecycle, 'under_review'), facts)
}

async function boardByFact(): Promise<string | null> {
  const app = await loadApplicationContext(handle.db, ref.id, signal)
  return app === null ? null : await hearingBoardByFact(handle.db, app, signal)
}

async function mayHold(board: string): Promise<boolean> {
  const app = await loadApplicationContext(handle.db, ref.id, signal)
  return app !== null && (await holdsResolvedHearingAuthority(handle.db, app, board, signal))
}

async function landBoardMeeting(date: string): Promise<string> {
  const boardId = await boardIdOf(handle.db, 'land_board')
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (mt, { and, eq }) => and(eq(mt.meetingDate, date), eq(mt.boardId, boardId)),
  })
  return rows[0]?.id ?? ''
}

async function landBoardDecision() {
  const { recordDecisionWithoutHearingAction } = await import(
    '@/app/(staff)/staff/boards/hearings/decisionActions'
  )
  return await postAction(
    handle.db,
    world.staff,
    recordDecisionWithoutHearingAction,
    {
      applicationId: ref.id,
      meetingId: await landBoardMeeting('2027-04-14'),
      votedOn: '2027-04-14',
      outcome: 'approved',
      motion: 'Move to approve.',
      votes: VOTES,
      findings: 'The proposal meets each criterion of the ordinance.',
    },
    at('2027-04-14'),
  )
}

async function reviewPanelMeeting(date: string): Promise<string> {
  const scheduled = await scheduleMeeting(
    handle.db,
    world.staff,
    {
      boardId: await boardIdOf(handle.db, 'review_panel'),
      meetingDate: date as CivilDate,
      kind: 'regular',
    },
    signal,
  )
  return scheduled.ok ? scheduled.value.meetingId : ''
}

function scheduleAt(meetingId: string) {
  return scheduleHearing(
    handle.db,
    world.staff,
    { applicationId: ref.id, meetingId, kind: 'public_hearing' },
    signal,
    at('2027-04-01'),
  )
}

describe('authority set by a case fact', () => {
  it('resolves to the planning board until a use variance is found', async () => {
    expect(await resolved()).toBe('land_board')
    expect(
      (await loadCasePanel(handle.db, ref, world.staff, signal, at('2027-04-14')))?.authority,
    ).toEqual({ key: 'land_board', label: 'Vellmora Land Board' })
    expect(await mayHold('land_board')).toBe(true)
    expect(await mayHold('review_panel')).toBe(false)
  })

  it('moves the case to the zoning board when the use variance holds', async () => {
    await recordVariance('needed')
    expect(await resolved()).toBe('review_panel')
    const panel = await loadCasePanel(handle.db, ref, world.staff, signal, at('2027-04-14'))
    expect(panel?.authority).toEqual({ key: 'review_panel', label: 'Vellmora Review Panel' })
    expect(await mayHold('review_panel')).toBe(true)
    expect(await mayHold('land_board')).toBe(false)
    expect(await boardByFact()).toBe('review_panel')
  })

  it("refuses the planning board's decision with its unmet reason when the variance holds", async () => {
    await recordVariance('needed')
    const panel = await loadCasePanel(handle.db, ref, world.staff, signal, at('2027-04-14'))
    expect(panel?.moves.find((m) => m.transitionKey === 'decide')?.hints).toEqual([
      'A condition of this move is not met.',
    ])
    const sent = await landBoardDecision()
    expect(sent).toEqual({ ok: false, error: 'That step is not available from the current state.' })
    expect(await caseTransitionsFor(handle.db, ref)).toEqual([])
  })

  it("records the planning board's decision through the same form when no variance is found", async () => {
    await recordVariance('not_needed')
    expect(await landBoardDecision()).toMatchObject({ ok: true })
    expect((await caseTransitionsFor(handle.db, ref)).at(-1)).toMatchObject({
      transitionKey: 'decide',
    })
  })

  it('schedules the hearing only at a meeting of the board the case fact names', async () => {
    await recordVariance('needed')
    expect(await scheduleAt(await landBoardMeeting('2027-04-14'))).toEqual({
      ok: false,
      error: 'wrong_board',
    })
    expect(await scheduleAt(await reviewPanelMeeting('2027-04-21'))).toMatchObject({ ok: true })
  })
})
