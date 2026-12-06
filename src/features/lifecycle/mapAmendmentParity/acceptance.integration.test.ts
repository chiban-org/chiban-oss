import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks, roleCapabilities } from '@/db/schema'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { transitionApplication } from '@/features/applications/transition'
import type { Actor } from '@/features/auth/actor'
import { recordCompletenessVote } from '@/features/boards/acceptance'
import { markComplete } from '@/features/building/completeness'
import { loadApplicationHearingsPanel } from '@/features/hearings/applicationPanel'
import { scheduleHearing } from '@/features/hearings/hearings'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { setActivePackForTest } from '@/features/packs/registry'
import { boardTypeBody, submitBoardApplication } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { applicationRow, clockRows, landBoardMeeting } from '@/test/mapAmendmentSteps'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'
import { XX_PB_SUBDIVISION_KEY } from '@/test/packs/xx/variants'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const AFTER = new Date('2027-01-20T15:00:00Z')
let handle: TestDb
let world: MapAmendmentWorld
let staff: Actor
let applicationId: string
let meetingId: string

async function mapAmendment(withList: boolean): Promise<string> {
  const id = await submitBoardApplication(handle.db, world, XX_MA_TYPE_KEY, '2027-01-04')
  await recordPropertyLocation(
    handle.db,
    world.staff,
    {
      applicationId: id,
      geographicDescription: null,
      crossStreets: 'Mill Street and Ferry Road',
      atIntersection: false,
    },
    signal,
  )
  if (withList) await issueListWithRecipients(handle.db, world, id, [recipient(1)], '2027-01-04')
  return id
}

function complete(id: string, actor: Actor = staff) {
  return markComplete(
    handle.db,
    actor,
    { applicationId: id, completedDate: d('2027-01-14') },
    signal,
    AFTER,
  )
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  staff = world.staff
  applicationId = await mapAmendment(true)
  meetingId = await landBoardMeeting(handle.db, '2027-03-10')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('staff acceptance of a map amendment on the runner', () => {
  it('moves a submitted map amendment to commission review on staff completeness', async () => {
    expect(await complete(applicationId)).toEqual(ok(undefined))
    expect(await stateOf(handle.db, applicationId)).toEqual({
      state: 'commission_review',
      stateCategory: 'open',
      substep: 'hearing',
      completedDate: '2027-01-14',
    })
    expect(await clockRows(handle.db, applicationId, 'xx.ma.commission')).toMatchObject([
      { startDate: '2027-01-14', currentDue: '2027-03-15' },
    ])
  })

  it('refuses completeness without an issued abutter list and starts no clock', async () => {
    const unlisted = await mapAmendment(false)
    const done = await complete(unlisted)
    expect(done.ok ? null : done.error).toMatchObject({ gateBlocked: expect.any(Array) })
    expect(await stateOf(handle.db, unlisted)).toMatchObject({
      state: 'filed',
      substep: null,
      completedDate: null,
    })
    expect(await clockRows(handle.db, unlisted, 'xx.ma.commission')).toEqual([])
    expect(await handle.db.select().from(clocks).where(eq(clocks.applicationId, unlisted))).toEqual(
      [],
    )
  })

  it('refuses a completeness vote on it', async () => {
    const voted = await recordCompletenessVote(
      handle.db,
      staff,
      { applicationId, meetingId, votedOn: d('2027-01-14'), outcome: 'accepted' },
      signal,
      AFTER,
    )
    expect(voted.ok ? null : voted.error).toBe('acceptance_by_staff')
  })

  it('refuses to schedule its hearing before completeness', async () => {
    const scheduled = await scheduleHearing(
      handle.db,
      staff,
      { applicationId, meetingId, kind: 'public_hearing' },
      signal,
    )
    expect(scheduled.ok ? null : scheduled.error).toBe('invalid_state')
  })

  it('schedules its hearing after completeness', async () => {
    await complete(applicationId)
    const scheduled = await scheduleHearing(
      handle.db,
      staff,
      { applicationId, meetingId, kind: 'public_hearing' },
      signal,
    )
    expect(scheduled.ok).toBe(true)
  })

  it('refuses completeness from a user with application.manage but not board.record', async () => {
    await handle.db
      .insert(roleCapabilities)
      .values({ role: 'inspector', capability: 'application.manage' })
    const manager = await staffActor(handle.db, 'inspector')
    const done = await complete(applicationId, manager)
    expect(done.ok ? null : done.error).toBe('forbidden')
    expect(await stateOf(handle.db, applicationId)).toMatchObject({
      state: 'filed',
      completedDate: null,
    })
  })

  it('leaves the base xx site plan on its completeness vote', async () => {
    await saveAndPublish(
      handle.db,
      world.admin,
      'application_type',
      'SUB',
      boardTypeBody(XX_PB_SUBDIVISION_KEY, 'SUB', 'SUB', {}, XX_MAP_AMENDMENT),
    )
    const sitePlanId = await submitBoardApplication(handle.db, world, 'SUB', '2027-01-04')
    await issueListWithRecipients(handle.db, world, sitePlanId, [recipient(1)], '2027-01-04')
    expect(await complete(sitePlanId)).toEqual(ok(undefined))
    expect(await stateOf(handle.db, sitePlanId)).toMatchObject({ state: 'submitted' })
  })

  it('lists the lifecycle targets of its moves on the staff page', async () => {
    const view = await getStaffApplicationView(handle.db, staff, applicationId, AFTER, signal)
    expect(view?.nextTransitions).toEqual(['commission_review', 'withdrawn'])
  })

  it('refuses a plain core move and leaves it filed', async () => {
    const row = await applicationRow(handle.db, applicationId)
    const moved = await handle.db.transaction((tx) =>
      transitionApplication(
        tx,
        staff,
        { applicationId, to: 'under_review', expectedRowVersion: row.rowVersion },
        signal,
        AFTER,
      ),
    )
    expect(moved.ok ? null : moved.error).toBe('invalid_transition')
    expect(await stateOf(handle.db, applicationId)).toMatchObject({ state: 'filed' })
  })

  it('offers hearing scheduling only once staff accept it, with the hearing kinds', async () => {
    const filed = await loadApplicationHearingsPanel(handle.db, staff, applicationId, signal)
    expect(filed?.canSchedule).toBe(false)
    expect((await complete(applicationId)).ok).toBe(true)
    const accepted = await loadApplicationHearingsPanel(handle.db, staff, applicationId, signal)
    expect(accepted?.canSchedule).toBe(true)
    expect(accepted?.scheduleKinds.map(([kind]) => kind)).toEqual(['public_hearing', 'rehearing'])
  })
})
