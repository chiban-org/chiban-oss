import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recomputeMeetingBoundClocks } from '@/features/clocks/recomputeMeetingBound'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_MEETING_NOTICE_SETTING,
  XX_NOTICE_DAYS_KEY,
  XX_NOTICED_MEETING_KEY,
} from '@/test/packs/xx/meetingNoticeSetting'

const resolved = vi.hoisted((): unknown[][] => [])

vi.mock('@/features/config/resolveSetting', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/features/config/resolveSetting')>()
  return {
    ...real,
    resolveClockSetting: (...args: Parameters<typeof real.resolveClockSetting>) => {
      resolved.push(args)
      return real.resolveClockSetting(...args)
    },
  }
})

const TYPE = 'XT'
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  resolved.length = 0
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_MEETING_NOTICE_SETTING)
  const classification = XX_MEETING_NOTICE_SETTING.manifest.classifications.find(
    (c) => c.key === 'xx.building_permit',
  )
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE,
    appTypeBody({
      key: TYPE,
      prefix: TYPE,
      classification: 'xx.building_permit',
      bindings: [...(classification?.mandatoryRuleKeys ?? []), XX_NOTICED_MEETING_KEY],
    }),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the date a meeting-bound clock reads its notice setting on', () => {
  it('resolves the notice setting as of the day the clock starts', async () => {
    const made = await makeApplication(handle.db, world, {}, at('2027-03-01'), TYPE)
    resolved.length = 0
    await fileApplication(handle.db, world, made.applicationId, '2027-03-01')
    const noticeReads = resolved.filter(
      (args) => (args[2] as { key: string }).key === XX_NOTICE_DAYS_KEY,
    )
    expect(noticeReads.length).toBeGreaterThan(0)
    expect(noticeReads.map((args) => args[3])).toEqual(noticeReads.map(() => '2027-03-01'))
  })

  it('resolves it as of the clock start when a meeting change recomputes the clock', async () => {
    const made = await makeApplication(handle.db, world, {}, at('2027-03-01'), TYPE)
    await fileApplication(handle.db, world, made.applicationId, '2027-03-01')
    resolved.length = 0
    await handle.db.transaction((tx) =>
      recomputeMeetingBoundClocks(tx, 'land_board', new AbortController().signal),
    )
    const noticeReads = resolved.filter(
      (args) => (args[2] as { key: string }).key === XX_NOTICE_DAYS_KEY,
    )
    expect(noticeReads.length).toBeGreaterThan(0)
    expect(noticeReads.map((args) => args[3])).toEqual(noticeReads.map(() => '2027-03-01'))
  })
})
