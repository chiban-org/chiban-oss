import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startClocksFor } from '@/features/clocks/startClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_APPEAL_PERIOD_KEY,
  XX_APPEAL_PERIOD_SETTING_KEY,
  XX_TOWN_SET_APPEAL_WINDOW,
} from '@/test/packs/xx/settingVariants'
import type { CivilDate } from '@/types/civilDate'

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

const signal = new AbortController().signal
const TYPE = 'XC'
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  resolved.length = 0
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_TOWN_SET_APPEAL_WINDOW)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE,
    appTypeBody({
      key: TYPE,
      prefix: TYPE,
      classification: 'xx.trade_permit',
      bindings: [XX_APPEAL_PERIOD_KEY],
    }),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the date a clock reads its town setting on', () => {
  it('resolves the setting of a clock started on a case as of the day the clock starts', async () => {
    const made = await makeApplication(handle.db, world, {}, at('2027-04-01'), TYPE)
    await fileApplication(handle.db, world, made.applicationId, '2027-04-05')
    resolved.length = 0
    await handle.db.transaction((tx) =>
      startClocksFor(tx, made.applicationId, 'board_vote', '2027-04-12' as CivilDate, signal),
    )
    expect(resolved).toContainEqual([
      expect.anything(),
      { kind: 'application', id: made.applicationId },
      { key: XX_APPEAL_PERIOD_SETTING_KEY, scoped: false },
      '2027-04-12',
      expect.anything(),
    ])
  })
})
