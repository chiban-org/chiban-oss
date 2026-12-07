import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { resolvedLength } from '@/features/clocks/resolvedLength'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_SCOPED_APPEAL_WINDOW } from '@/test/packs/xx/scopedAppealWindow'
import { XX_BP_REVIEW_DAYS_KEY, XX_BP_REVIEW_KEY } from '@/test/packs/xx/scopedSettingRules'

const signal = new AbortController().signal
const TYPE = 'XT'
let handle: TestDb
let world: AppLifecycleWorld
let typedApp: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_SCOPED_APPEAL_WINDOW)
  const classification = XX_SCOPED_APPEAL_WINDOW.manifest.classifications.find(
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
      bindings: [...(classification?.mandatoryRuleKeys ?? []), XX_BP_REVIEW_KEY],
    }),
  )
  await saveAndPublish(handle.db, world.admin, 'town_rule_setting', XX_BP_REVIEW_DAYS_KEY, {
    ruleKey: XX_BP_REVIEW_DAYS_KEY,
    adoptingAuthority: 'Select Board',
    adoptedOn: '2027-01-05',
    value: 30,
    byApplicationType: { [TYPE]: 45 },
  })
  typedApp = (await makeApplication(handle.db, world, {}, at('2027-03-01'), TYPE)).applicationId
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function windowLengthFor(applicationId: string, routeKey: string): Promise<number> {
  const route = activePack().appealRoutes.find((r) => r.key === routeKey)
  if (route?.windowRuleKey == null) {
    throw new AppError(ErrorIds.DB_INVARIANT, `no window on route ${routeKey}`)
  }
  const rule = ruleByKey(loadPack(), route.windowRuleKey)
  if (rule.kind !== 'clock') throw new AppError(ErrorIds.DB_INVARIANT, 'not a clock rule')
  return (await resolvedLength(handle.db, rule, signal, applicationId)).value
}

describe('a route window scoped by application type', () => {
  it('sizes the appeal window by the challenged application type', async () =>
    expect(await windowLengthFor(typedApp, 'xx.admin_to_board')).toBe(45))
})
