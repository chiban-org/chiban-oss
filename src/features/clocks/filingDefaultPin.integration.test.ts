import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_BP_REVIEW_AFTER_COMPLETION_KEY,
  XX_BP_REVIEW_DAYS_KEY,
  XX_BP_REVIEW_KEY,
  XX_SCOPED_SETTING_RULES,
} from '@/test/packs/xx/scopedSettingRules'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const TYPE = 'XT'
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
    TYPE,
    appTypeBody({
      key: TYPE,
      prefix: TYPE,
      classification: 'xx.building_permit',
      bindings: [
        ...(classification?.mandatoryRuleKeys ?? []),
        XX_BP_REVIEW_KEY,
        XX_BP_REVIEW_AFTER_COMPLETION_KEY,
      ],
    }),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function publishTypeValue(days: number) {
  const { publishAction } = await import('@/app/(staff)/staff/settings/actions')
  return await postAction(
    handle.db,
    world.admin,
    publishAction,
    {
      kind: 'town_rule_setting',
      key: XX_BP_REVIEW_DAYS_KEY,
      body: JSON.stringify({
        ruleKey: XX_BP_REVIEW_DAYS_KEY,
        adoptingAuthority: 'Select Board',
        adoptedOn: '2027-01-05',
        value: 30,
        byApplicationType: { [TYPE]: days },
      }),
    },
    at('2027-03-03'),
  )
}

async function fileOn(day: string): Promise<string> {
  const { applicationId } = await makeApplication(handle.db, world, {}, at(day), TYPE)
  const app = await loadApplicationContext(handle.db, applicationId, signal)
  const submitted = await submitApplication(
    handle.db,
    world.applicant,
    {
      applicationId,
      values: { classification: 'residential' },
      attestation: { statementSha256: attestationHash(app?.typeBody.attestationText ?? '') },
    },
    signal,
    at(day),
  )
  expect(submitted.ok).toBe(true)
  return applicationId
}

async function dueOf(applicationId: string, ruleKey: string): Promise<string | null | undefined> {
  const [row] = await handle.db
    .select({ due: clocks.currentDue })
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, ruleKey)))
  return row?.due
}

describe('a scoped setting the town had not published at filing', () => {
  it('keeps the pack default the case was filed under after the town publishes a value', async () => {
    const app = await fileOn('2027-03-01')
    expect(await dueOf(app, XX_BP_REVIEW_KEY)).toBe('2027-03-31')
    expect(await publishTypeValue(10)).toMatchObject({ ok: true })
    await handle.db.transaction((tx) =>
      startClocksFor(tx, app, 'application_completed', '2027-03-05' as CivilDate, signal),
    )
    expect(await dueOf(app, XX_BP_REVIEW_AFTER_COMPLETION_KEY)).toBe('2027-04-05')
  })

  it('uses the published value for a case filed after the town publishes it', async () => {
    expect(await publishTypeValue(10)).toMatchObject({ ok: true })
    const app = await fileOn('2027-03-04')
    expect(await dueOf(app, XX_BP_REVIEW_KEY)).toBe('2027-03-15')
  })
})
