import { and, asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StartEvent } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_CS_DELIVERY_DUE_KEY } from '@/test/packs/xx/clockStepRules'
import { XX_FOLLOW_UP_STARTS, XX_FS_PROJECT_KEY } from '@/test/packs/xx/followUpStartRules'
import type { CivilDate } from '@/types/civilDate'
import { startRuleClock } from './clockStep'

const signal = new AbortController().signal
const TYPE = 'XF'

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_FOLLOW_UP_STARTS)
  const mandatory =
    XX_FOLLOW_UP_STARTS.manifest.classifications.find((c) => c.key === 'xx.building_permit')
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
      bindings: [...mandatory, XX_CS_DELIVERY_DUE_KEY, XX_FS_PROJECT_KEY],
    }),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function pinnedCase(): Promise<string> {
  return (
    await makeApplication(handle.db, world, { state: 'under_review' }, at('2027-05-03'), TYPE)
  ).applicationId
}

const ONE_MET = [{ startDate: '2027-05-04', status: 'met' }]
const TWO_RUNNING = [
  { startDate: '2027-05-04', status: 'running' },
  { startDate: '2027-05-06', status: 'running' },
]

async function emit(applicationId: string, event: StartEvent, on: string): Promise<void> {
  await handle.db.transaction((tx) =>
    startClocksFor(tx, applicationId, event, on as CivilDate, signal),
  )
}

async function followUp(applicationId: string, ruleKey: string, on: string): Promise<void> {
  await handle.db.transaction((tx) =>
    startRuleClock(
      tx,
      {
        ref: { kind: 'application', id: applicationId },
        ruleKey,
        onDate: on as CivilDate,
        startedByEventSeq: 0,
        decisionFacts: {},
        now: at(on),
      },
      signal,
    ),
  )
}

async function meetAll(applicationId: string, on: string): Promise<void> {
  await handle.db
    .update(clocks)
    .set({ status: 'met', metOn: on })
    .where(clocksOfApplication(applicationId))
}

const XX_BP_DECISION_KEY = 'xx.bp.decision'
const OVERDUE_THEN_RUNNING = [
  { startDate: '2027-05-04', status: 'overdue' },
  { startDate: '2027-05-06', status: 'running' },
]

async function markOverdue(applicationId: string): Promise<void> {
  await handle.db
    .update(clocks)
    .set({ status: 'overdue' })
    .where(clocksOfApplication(applicationId))
}

async function clocksOf(applicationId: string, ruleKey: string) {
  return await handle.db
    .select({ startDate: clocks.startDate, status: clocks.status })
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, ruleKey)))
    .orderBy(asc(clocks.startDate))
}

describe('a pinned case starts a rule clock only where core would', () => {
  it('starts no second project approval clock on an engine event once the first is met', async () => {
    const pinned = await pinnedCase()
    await emit(pinned, 'project_final_approval', '2027-05-04')
    await meetAll(pinned, '2027-05-08')
    await emit(pinned, 'project_final_approval', '2027-05-10')
    expect(await clocksOf(pinned, XX_FS_PROJECT_KEY)).toEqual(ONE_MET)
  })

  it('starts no second project approval clock on a follow-up once the first is met', async () => {
    const pinned = await pinnedCase()
    await followUp(pinned, XX_FS_PROJECT_KEY, '2027-05-04')
    await meetAll(pinned, '2027-05-08')
    await followUp(pinned, XX_FS_PROJECT_KEY, '2027-05-10')
    expect(await clocksOf(pinned, XX_FS_PROJECT_KEY)).toEqual(ONE_MET)
  })

  it('starts a second delivery clock on a follow-up for a second date while the first is open', async () => {
    const pinned = await pinnedCase()
    await followUp(pinned, XX_CS_DELIVERY_DUE_KEY, '2027-05-04')
    await followUp(pinned, XX_CS_DELIVERY_DUE_KEY, '2027-05-06')
    expect(await clocksOf(pinned, XX_CS_DELIVERY_DUE_KEY)).toEqual(TWO_RUNNING)
  })

  it('starts a second clock on an engine event while the first is only overdue', async () => {
    const pinned = await pinnedCase()
    await emit(pinned, 'application_completed', '2027-05-04')
    await markOverdue(pinned)
    await emit(pinned, 'application_completed', '2027-05-06')
    expect(await clocksOf(pinned, XX_BP_DECISION_KEY)).toEqual(OVERDUE_THEN_RUNNING)
  })

  it('starts a second clock on a follow-up while the first is only overdue', async () => {
    const pinned = await pinnedCase()
    await followUp(pinned, XX_BP_DECISION_KEY, '2027-05-04')
    await markOverdue(pinned)
    await followUp(pinned, XX_BP_DECISION_KEY, '2027-05-06')
    expect(await clocksOf(pinned, XX_BP_DECISION_KEY)).toEqual(OVERDUE_THEN_RUNNING)
  })
})
