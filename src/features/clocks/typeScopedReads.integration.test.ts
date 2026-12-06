import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, configVersions } from '@/db/schema'
import { loadLateAppealWarning } from '@/features/applications/appealTimeliness'
import { loadApplicationContext } from '@/features/applications/context'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import { effectiveNoticeLeadDays } from '@/features/clocks/noticeLead'
import { townAppealRightsFromRoutes } from '@/features/decisions/appealRights'
import type { FormBody } from '@/features/forms/formSchema'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_BP_MEETING_REVIEW_KEY,
  XX_SCOPED_APPEAL_WINDOW,
} from '@/test/packs/xx/scopedAppealWindow'
import { XX_BP_REVIEW_DAYS_KEY, XX_BP_REVIEW_KEY } from '@/test/packs/xx/scopedSettingRules'

const signal = new AbortController().signal
const TYPE = 'XT'
let handle: TestDb
let world: AppLifecycleWorld
let applicationId: string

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
  applicationId = await fileOn('2027-03-01')
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function withAppealedDecisionOn(date: string) {
  const app = await loadApplicationContext(handle.db, applicationId, signal)
  const [version] = await handle.db
    .select()
    .from(configVersions)
    .where(eq(configVersions.id, app?.pins.form ?? ''))
  const body = version?.body as FormBody
  const field = {
    key: 'decision_date',
    label: 'Date of the decision appealed',
    type: 'date' as const,
    required: true,
    fact: 'appealedDecisionDate' as const,
  }
  await handle.db
    .update(configVersions)
    .set({ body: { ...body, fields: [...body.fields, field] } })
    .where(eq(configVersions.id, app?.pins.form ?? ''))
  await handle.db
    .update(applications)
    .set({ values: { ...app?.values, decision_date: date } })
    .where(eq(applications.id, applicationId))
  return await loadApplicationContext(handle.db, applicationId, signal)
}

describe('reads of a setting scoped to the case type', () => {
  it('leads a meeting notice by the value for the case type', async () => {
    const rule = ruleByKey(loadPack(), XX_BP_MEETING_REVIEW_KEY)
    if (rule.kind !== 'clock') throw new AppError(ErrorIds.DB_INVARIANT, 'not a clock')
    const facts = { classification: null, dwellingUnits: null, afterTheFact: false }
    expect(
      await effectiveNoticeLeadDays(handle.db, rule, facts, loadPack(), signal, applicationId),
    ).toBe(45)
  })

  it('states the appeal window for the case type in the appeal rights', async () => {
    const rights = await townAppealRightsFromRoutes(
      handle.db,
      {
        kind: 'administrative_decision',
        outcome: 'denied',
        significant: null,
        classification: 'xx.building_permit',
      },
      signal,
      applicationId,
    )
    expect(rights).toContain('within 45 days')
  })

  it('warns of a late appeal by the window for the case type', async () => {
    const app = await withAppealedDecisionOn('2027-01-20')
    expect(await loadLateAppealWarning(handle.db, app, signal)).toBeNull()
  })
})
