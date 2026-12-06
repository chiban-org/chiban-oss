import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { loadApplicationContext } from '@/features/applications/context'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import { effectiveNoticeLeadDays } from '@/features/clocks/noticeLead'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_MEETING_NOTICE_SETTING,
  XX_NOTICE_DAYS_KEY,
  XX_NOTICED_MEETING_KEY,
} from '@/test/packs/xx/meetingNoticeSetting'

const signal = new AbortController().signal
const TYPE = 'XT'
let handle: TestDb
let world: AppLifecycleWorld

async function publishNoticeDays(forType: number): Promise<void> {
  await saveAndPublish(handle.db, world.admin, 'town_rule_setting', XX_NOTICE_DAYS_KEY, {
    ruleKey: XX_NOTICE_DAYS_KEY,
    adoptingAuthority: 'Select Board',
    adoptedOn: '2027-01-05',
    value: 10,
    byApplicationType: { [TYPE]: forType },
  })
}

beforeEach(async () => {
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
  await publishNoticeDays(12)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function fileOn(day: string): Promise<string> {
  const made = await makeApplication(handle.db, world, {}, at(day), TYPE)
  const app = await loadApplicationContext(handle.db, made.applicationId, signal)
  const submitted = await submitApplication(
    handle.db,
    world.applicant,
    {
      applicationId: made.applicationId,
      values: { classification: 'residential' },
      attestation: { statementSha256: attestationHash(app?.typeBody.attestationText ?? '') },
    },
    signal,
    at(day),
  )
  expect(submitted.ok).toBe(true)
  return made.applicationId
}

describe('a notice setting a bound meeting rule reads through its notice rule', () => {
  it('keeps the value in force when the case was filed', async () => {
    const applicationId = await fileOn('2027-03-01')
    await publishNoticeDays(20)
    const rule = ruleByKey(loadPack(), XX_NOTICED_MEETING_KEY)
    if (rule.kind !== 'clock') throw new AppError(ErrorIds.DB_INVARIANT, 'not a clock')
    const facts = { classification: null, dwellingUnits: null, afterTheFact: false }
    expect(
      await effectiveNoticeLeadDays(handle.db, rule, facts, loadPack(), signal, applicationId),
    ).toBe(12)
  })
})
