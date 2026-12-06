import { randomUUID } from 'node:crypto'
import { and, asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, boardMeetings, clocks, hearings, noticeSets } from '@/db/schema'
import { startClocksFor } from '@/features/clocks/startClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StartEvent } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_CLOCK_STEP_RULES,
  XX_CS_DELIVERY_DUE_KEY,
  XX_CS_HEARING_KEY,
} from '@/test/packs/xx/clockStepRules'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const TYPE = 'XH'

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_CLOCK_STEP_RULES)
  const mandatory =
    XX_CLOCK_STEP_RULES.manifest.classifications.find((c) => c.key === 'xx.building_permit')
      ?.mandatoryRuleKeys ?? []
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE,
    appTypeBody({
      key: TYPE,
      prefix: TYPE,
      classification: 'xx.building_permit',
      bindings: [...mandatory, XX_CS_HEARING_KEY, XX_CS_DELIVERY_DUE_KEY],
    }),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function twins(): Promise<{ core: string; pinned: string }> {
  const made = async () =>
    (await makeApplication(handle.db, world, { state: 'under_review' }, at('2027-05-03'), TYPE))
      .applicationId
  const core = await made()
  await handle.db
    .update(applications)
    .set({ lifecycleKey: null, lifecycleVersion: null })
    .where(eq(applications.id, core))
  return { core, pinned: await made() }
}

async function scheduleHearing(applicationId: string, heldOn: string | null = null): Promise<void> {
  const [meeting] = await handle.db
    .insert(boardMeetings)
    .values({
      boardId: world.reviewPanelId,
      meetingDate: '2027-05-20',
      kind: 'regular',
      createdBy: randomUUID(),
    })
    .onConflictDoNothing()
    .returning({ id: boardMeetings.id })
  const meetingId =
    meeting?.id ??
    (
      await handle.db
        .select({ id: boardMeetings.id })
        .from(boardMeetings)
        .where(eq(boardMeetings.boardId, world.reviewPanelId))
    )[0]?.id ??
    ''
  const [notice] = await handle.db
    .insert(noticeSets)
    .values({ subjectKind: 'hearing', subjectId: randomUUID(), anchorDate: '2027-05-04' })
    .returning({ id: noticeSets.id })
  await handle.db.insert(hearings).values({
    applicationId,
    meetingId,
    kind: 'public_hearing',
    status: heldOn === null ? 'scheduled' : 'held',
    heldOn,
    noticeSetId: notice?.id ?? '',
    createdBy: world.staff.userId,
  })
}

async function emit(applicationId: string, event: StartEvent, on: string): Promise<void> {
  await handle.db.transaction((tx) =>
    startClocksFor(tx, applicationId, event, on as CivilDate, signal),
  )
}

async function clocksOf(applicationId: string, ruleKey: string) {
  return await handle.db
    .select({ startDate: clocks.startDate, status: clocks.status, metOn: clocks.metOn })
    .from(clocks)
    .where(and(eq(clocks.applicationId, applicationId), eq(clocks.ruleKey, ruleKey)))
    .orderBy(asc(clocks.startDate))
}

describe('engine events on a pinned case start the clocks core starts', () => {
  it('starts the hearing clock on acceptance when a hearing is already scheduled', async () => {
    const { core, pinned } = await twins()
    await scheduleHearing(core)
    await scheduleHearing(pinned)
    await emit(core, 'application_accepted', '2027-05-04')
    await emit(pinned, 'application_accepted', '2027-05-04')
    expect(await clocksOf(core, XX_CS_HEARING_KEY)).toHaveLength(1)
    expect(await clocksOf(pinned, XX_CS_HEARING_KEY)).toEqual(
      await clocksOf(core, XX_CS_HEARING_KEY),
    )
  })

  it('starts a second delivery clock for a second vote while the first is open', async () => {
    const { core, pinned } = await twins()
    for (const id of [core, pinned]) {
      await emit(id, 'board_vote', '2027-05-04')
      await emit(id, 'board_vote', '2027-05-06')
    }
    expect(await clocksOf(core, XX_CS_DELIVERY_DUE_KEY)).toHaveLength(2)
    expect(await clocksOf(pinned, XX_CS_DELIVERY_DUE_KEY)).toEqual(
      await clocksOf(core, XX_CS_DELIVERY_DUE_KEY),
    )
  })

  it('meets the hearing clock on the held date when the hearing was held before acceptance', async () => {
    const { core, pinned } = await twins()
    await scheduleHearing(core, '2027-05-02')
    await scheduleHearing(pinned, '2027-05-02')
    await emit(core, 'application_accepted', '2027-05-04')
    await emit(pinned, 'application_accepted', '2027-05-04')
    expect(await clocksOf(core, XX_CS_HEARING_KEY)).toEqual([
      expect.objectContaining({ status: 'met', metOn: '2027-05-02' }),
    ])
    expect(await clocksOf(pinned, XX_CS_HEARING_KEY)).toEqual(
      await clocksOf(core, XX_CS_HEARING_KEY),
    )
  })
})
