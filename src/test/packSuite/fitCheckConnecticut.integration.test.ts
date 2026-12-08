import '@/test/panelForm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '@/db/client'
import { cancelMeeting, scheduleMeeting } from '@/features/boards/meetings'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkPrerequisite } from '@/features/lifecycle/links/prerequisite'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { boardIdOf, setupBoardWorld } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  eventRows,
  type LifecycleWorld,
  runClocksDaily,
  submitAsApplicant,
} from '@/test/lifecycleFixtures'
import { clockDue, clockRows, move, staff, vote } from '@/test/packSuite/fitCheckMoves'
import { lifecyclePinText } from '@/test/packSuite/lifecycles'
import { expectPin } from '@/test/packSuite/pins'
import {
  XX_CT_PACK,
  XX_CT_WETLANDS_LINK,
  XX_CT_WETLANDS_TYPE,
  XX_CT_WETLANDS_TYPE_KEY,
  XX_CT_ZONING_CLASSIFICATION_KEY,
  XX_CT_ZONING_TYPE,
  XX_CT_ZONING_TYPE_KEY,
} from '@/test/packs/xx/fitCheck/connecticut'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

let handle: TestDb
let db: Db
let world: LifecycleWorld
let zoning: CaseRef
let wetlands: CaseRef

type MeetingPlan = readonly (readonly [string, 'scheduled' | 'cancelled'])[]

beforeEach(async () => {
  handle = await makeTestDb()
  db = handle.db
  setActivePackForTest(XX_CT_PACK)
  const board = await setupBoardWorld(db, {
    pack: XX_CT_PACK,
    classificationKey: XX_CT_ZONING_CLASSIFICATION_KEY,
    pbMeetings: ['2027-07-01', '2027-09-01'],
    zbaMeetings: ['2027-07-08'],
  })
  await saveAndPublish(
    db,
    board.admin,
    'application_type',
    XX_CT_ZONING_TYPE_KEY,
    XX_CT_ZONING_TYPE,
  )
  await saveAndPublish(
    db,
    board.admin,
    'application_type',
    XX_CT_WETLANDS_TYPE_KEY,
    XX_CT_WETLANDS_TYPE,
  )
  world = {
    ...board,
    landBoardId: await boardIdOf(db, 'land_board'),
    reviewPanelId: await boardIdOf(db, 'review_panel'),
  }
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function landBoardMeeting(on: string, status: 'scheduled' | 'cancelled'): Promise<void> {
  const made = await scheduleMeeting(
    db,
    world.staff,
    { boardId: world.landBoardId, meetingDate: on as CivilDate, kind: 'regular' },
    signal,
  )
  if (!made.ok) expect.fail(`meeting ${on}: ${made.error}`)
  if (status === 'cancelled') {
    const cancelled = await cancelMeeting(
      db,
      world.staff,
      { meetingId: made.value.meetingId, reason: 'No quorum' },
      signal,
      new Date(`${on}T00:00:00Z`),
    )
    expect(cancelled).toMatchObject({ ok: true })
  }
}

async function submitted(typeKey: string, on: string): Promise<CaseRef> {
  const now = new Date(`${on}T12:00:00Z`)
  const { applicationId } = await makeApplication(db, world, {}, now, typeKey)
  expect(await submitAsApplicant(db, world, applicationId, now)).toMatchObject({ ok: true })
  return { kind: 'application', id: applicationId }
}

async function openZoningAndWetlands(
  receivedOn: string,
  options: { meetings: MeetingPlan },
): Promise<void> {
  for (const [on, status] of options.meetings) await landBoardMeeting(on, status)
  zoning = await submitted(XX_CT_ZONING_TYPE_KEY, receivedOn)
  wetlands = await submitted(XX_CT_WETLANDS_TYPE_KEY, receivedOn)
  await db.transaction((tx) =>
    linkPrerequisite(
      tx,
      {
        linkKind: XX_CT_WETLANDS_LINK,
        dependent: zoning,
        prerequisite: wetlands,
        on: receivedOn as CivilDate,
      },
      signal,
    ),
  )
}

function ext(days: number) {
  return staff({ extension_days: String(days) })
}

async function eventKeys(ref: CaseRef): Promise<string[]> {
  return (await eventRows(db, ref)).map(([key]) => String(key))
}

async function decideReasons(): Promise<string[]> {
  const blocked = await blockedMoves(
    db,
    zoning,
    world.staff,
    signal,
    new Date('2027-07-01T16:00:00Z'),
  )
  return blocked.find((b) => b.transitionKey === 'decide')?.reasons ?? ['not blocked']
}

describe('Connecticut chained clocks with a derived receipt, a pool and a wetlands prerequisite', () => {
  it('chains the clocks, honours the pool and waits for the wetlands decision', async () => {
    await openZoningAndWetlands('2027-01-04', {
      meetings: [
        ['2027-01-12', 'cancelled'],
        ['2027-01-26', 'scheduled'],
      ],
    })
    await runClocksDaily(db, '2027-01-25')
    expect(await eventKeys(zoning)).not.toContain('xx.received_by_board')
    await runClocksDaily(db, '2027-01-26')
    expect(await clockDue(db, zoning, 'xx.ct.hearing_start')).toBe('2027-04-01')
    expect(await move(db, world, zoning, 'extend_hearing_start', ext(20), '2027-03-25')).toEqual({
      error: null,
    })
    expect(await clockDue(db, zoning, 'xx.ct.hearing_start')).toBe('2027-04-21')
    expect(await move(db, world, zoning, 'open_hearing', staff(), '2027-04-15')).toEqual({
      error: null,
    })
    expect(await clockDue(db, zoning, 'xx.ct.hearing_close')).toBe('2027-05-20')
    expect(await move(db, world, zoning, 'extend_hearing_close', ext(15), '2027-05-10')).toEqual({
      error: null,
    })
    expect(await clockDue(db, zoning, 'xx.ct.hearing_close')).toBe('2027-06-04')
    expect(await move(db, world, zoning, 'close_hearing', staff(), '2027-06-01')).toEqual({
      error: null,
    })
    expect(await clockDue(db, zoning, 'xx.ct.decision')).toBe('2027-08-05')
    expect((await move(db, world, zoning, 'decide', vote('grant'), '2027-07-01')).error).toBe(
      'invalid_transition',
    )
    expect(await decideReasons()).toEqual(['Inland wetlands application is open.'])
    expect(await move(db, world, wetlands, 'decide', vote('grant'), '2027-07-08')).toEqual({
      error: null,
    })
    expect(await clockDue(db, zoning, 'xx.ct.decision')).toBe('2027-08-12')
    expect(await move(db, world, zoning, 'extend_decision', ext(28), '2027-07-20')).toEqual({
      error: null,
    })
    expect(await clockDue(db, zoning, 'xx.ct.decision')).toBe('2027-09-09')
    expect((await move(db, world, zoning, 'extend_decision', ext(3), '2027-07-21')).error).toBe(
      'extension_pool_exhausted',
    )
    expect(await move(db, world, zoning, 'decide', vote('grant'), '2027-09-01')).toEqual({
      error: null,
    })
    expect((await clockRows(db, zoning)).map((r) => [r[0], r[5]])).toEqual([
      ['xx.ct.hearing_start', 'met'],
      ['xx.ct.hearing_close', 'met'],
      ['xx.ct.decision', 'met'],
    ])
    await expectPin(
      'xx',
      'fitCheck',
      await lifecyclePinText(db, zoning, { holds: true }),
      'ct chained clocks',
    )
  })
})
