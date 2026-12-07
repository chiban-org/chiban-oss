import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getPublishedAsOf } from '@/features/config/store'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_APPEAL_PERIOD_SETTING_KEY,
  XX_TOWN_SET_APPEAL_WINDOW,
} from '@/test/packs/xx/settingVariants'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const KEY = XX_APPEAL_PERIOD_SETTING_KEY
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_TOWN_SET_APPEAL_WINDOW)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function publishValue(value: number, day: string) {
  const { publishAction } = await import('@/app/(staff)/staff/settings/actions')
  const body = { ruleKey: KEY, adoptingAuthority: 'Select Board', adoptedOn: day, value }
  const published = await postAction(
    handle.db,
    world.admin,
    publishAction,
    { kind: 'town_rule_setting', key: KEY, body: JSON.stringify(body) },
    at(day),
  )
  expect(published).toMatchObject({ ok: true })
}

async function retire(day: string) {
  const { retireTownRuleAction } = await import('@/app/(staff)/staff/settings/actions')
  const retired = await postAction(
    handle.db,
    world.admin,
    retireTownRuleAction,
    { kind: 'town_rule_setting', key: KEY },
    at(day),
  )
  expect(retired).toMatchObject({ ok: true })
}

const versionOn = async (day: string) =>
  (await getPublishedAsOf(handle.db, 'town_rule_setting', KEY, day as CivilDate, signal))
    ?.version ?? null

describe('a town value the town retired', () => {
  it('is in force before the retirement and not from its day', async () => {
    await publishValue(45, '2027-01-05')
    await retire('2027-03-01')
    expect(await versionOn('2027-02-28')).toBe(1)
    expect(await versionOn('2027-03-01')).toBeNull()
  })

  it('leaves the pack default in force until the town publishes a value again', async () => {
    await publishValue(45, '2027-01-05')
    await retire('2027-03-01')
    await publishValue(30, '2027-04-10')
    expect(await versionOn('2027-03-15')).toBeNull()
    expect(await versionOn('2027-04-10')).toBe(2)
  })
})
