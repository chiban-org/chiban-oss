import { afterEach, describe, expect, it } from 'vitest'
import { determinationAnswers } from '@/db/schema'
import { scheduleMeeting } from '@/features/boards/meetings'
import { loadApplicationHearingsPanel } from '@/features/hearings/applicationPanel'
import { scheduleHearing } from '@/features/hearings/hearings'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { bindSlot } from '@/test/packSuite/fitCheckMoves'
import { XX_SLOT_AUTHORITY_PACK, XX_VARIANCE_SLOT } from '@/test/packs/xx/hearingAuthoritySlot'
import {
  XX_COMBINED_KEY,
  XX_COMBINED_PACK,
  XX_COMBINED_TYPE_KEY,
  XX_USE_VARIANCE,
} from '@/test/packs/xx/vocabulary/linksAuthority'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW = at('2027-04-01')

let handle: TestDb
let world: AppLifecycleWorld

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function varianceCase(pack: StatePack): Promise<string> {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, pack)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    XX_COMBINED_TYPE_KEY,
    boardTypeBody(XX_COMBINED_KEY, XX_COMBINED_TYPE_KEY, XX_COMBINED_TYPE_KEY, {}, pack),
  )
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'under_review', receivedDate: '2027-03-02', completedDate: '2027-03-24' },
    at('2027-03-02'),
    XX_COMBINED_TYPE_KEY,
  )
  await handle.db.insert(determinationAnswers).values({
    applicationId: made.applicationId,
    determinationKey: XX_USE_VARIANCE,
    answer: 'needed',
    determinedOn: '2027-03-25',
    determinedBy: world.staff.userId,
  })
  return made.applicationId
}

async function meetingOf(kind: string, date: string): Promise<string> {
  const scheduled = await scheduleMeeting(
    handle.db,
    world.staff,
    { boardId: await boardIdOf(handle.db, kind), meetingDate: date as CivilDate, kind: 'regular' },
    signal,
  )
  return scheduled.ok ? scheduled.value.meetingId : ''
}

async function offeredMeetings(applicationId: string): Promise<string[]> {
  const panel = await loadApplicationHearingsPanel(handle.db, world.staff, applicationId, signal)
  return (panel?.scheduleMeetings ?? []).map((m) => m.id)
}

function scheduleAt(applicationId: string, meetingId: string) {
  return scheduleHearing(
    handle.db,
    world.staff,
    { applicationId, meetingId, kind: 'public_hearing' },
    signal,
    NOW,
  )
}

describe('scheduling the hearing of a board a case fact selects', () => {
  it('offers the meetings of the selected board, and schedules there', async () => {
    const applicationId = await varianceCase(XX_COMBINED_PACK)
    const panelMeeting = await meetingOf('review_panel', '2027-04-21')
    expect(panelMeeting).not.toBe('')
    expect(await offeredMeetings(applicationId)).toContain(panelMeeting)
    expect(await scheduleAt(applicationId, panelMeeting)).toMatchObject({ ok: true })
  })

  it('schedules at a meeting of the board bound to the selected slot', async () => {
    const applicationId = await varianceCase(XX_SLOT_AUTHORITY_PACK)
    expect(
      await bindSlot(handle.db, world, { [XX_VARIANCE_SLOT]: 'review_panel' }, '2027-03-10'),
    ).toEqual({ error: null })
    const panelMeeting = await meetingOf('review_panel', '2027-04-21')
    expect(await offeredMeetings(applicationId)).toContain(panelMeeting)
    expect(await scheduleAt(applicationId, panelMeeting)).toMatchObject({ ok: true })
  })
})
