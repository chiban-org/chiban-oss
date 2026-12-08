import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_BP_REVIEW_DAYS_KEY,
  XX_BP_REVIEW_KEY,
  XX_SCOPED_SETTING_RULES,
} from '@/test/packs/xx/scopedSettingRules'

const ROW_KEY = 'XB'
const BODY_KEY = 'XT'
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_SCOPED_SETTING_RULES)
  const classification = XX_SCOPED_SETTING_RULES.manifest.classifications.find(
    (c) => c.key === 'xx.building_permit',
  )
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    ROW_KEY,
    appTypeBody({
      key: BODY_KEY,
      prefix: ROW_KEY,
      classification: 'xx.building_permit',
      bindings: [...(classification?.mandatoryRuleKeys ?? []), XX_BP_REVIEW_KEY],
    }),
  )
  await saveAndPublish(handle.db, world.admin, 'town_rule_setting', XX_BP_REVIEW_DAYS_KEY, {
    ruleKey: XX_BP_REVIEW_DAYS_KEY,
    adoptingAuthority: 'Select Board',
    adoptedOn: '2027-01-05',
    value: 30,
    byApplicationType: { [ROW_KEY]: 20, [BODY_KEY]: 45 },
  })
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a scoped clock setting on a type whose body names another key', () => {
  it('reads the value for the key the pinned type body names', async () => {
    const made = await makeApplication(handle.db, world, {}, at('2027-03-01'), ROW_KEY)
    await fileApplication(handle.db, world, made.applicationId, '2027-03-01')
    const [row] = await handle.db
      .select({ lengthValue: clocks.lengthValue })
      .from(clocks)
      .where(and(clocksOfApplication(made.applicationId), eq(clocks.ruleKey, XX_BP_REVIEW_KEY)))
    expect(row?.lengthValue).toBe(45)
  })
})
