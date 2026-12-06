import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { appealNodes } from '@/db/schema'
import {
  loadAdministrativeAppeals,
  recordAdministrativeDecision,
} from '@/features/appeals/adminAppeals'
import { loadApplicationContext } from '@/features/applications/context'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_SCOPED_APPEAL_WINDOW } from '@/test/packs/xx/scopedAppealWindow'
import { XX_BP_REVIEW_DAYS_KEY, XX_BP_REVIEW_KEY } from '@/test/packs/xx/scopedSettingRules'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const TYPE = 'XT'
let handle: TestDb
let world: AppLifecycleWorld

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
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function decidedPermit(): Promise<{ nodeId: string; applicationId: string }> {
  const made = await makeApplication(handle.db, world, {}, at('2027-03-01'), TYPE)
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
    at('2027-03-01'),
  )
  expect(submitted.ok).toBe(true)
  const decided = await recordAdministrativeDecision(
    handle.db,
    world.admin,
    {
      applicationNumber: made.number,
      occurredOn: '2027-03-05' as CivilDate,
      now: at('2027-03-05'),
    },
    signal,
  )
  if (!decided.ok) throw new AppError(ErrorIds.DB_INVARIANT, `decision refused: ${decided.error}`)
  return decided.value
}

describe('the appeal window of an administrative decision under a type-scoped length', () => {
  it('shows the window for the case type on the appeal register', async () => {
    await decidedPermit()
    const lines = await loadAdministrativeAppeals(handle.db, world.admin, signal, at('2027-03-10'))
    expect(lines?.map((l) => l.statusText)).toEqual([
      'Not appealed. The appeal window ends April 19, 2027.',
    ])
  })

  it('records an appeal filed within the window for the case type as timely', async () => {
    const { nodeId } = await decidedPermit()
    const { addAppealNodeAction } = await import(
      '@/app/(staff)/staff/boards/hearings/decisionActions'
    )
    const sent = await postAction(
      handle.db,
      world.admin,
      addAppealNodeAction,
      {
        parentId: nodeId,
        kind: 'board_appeal',
        occurredOn: '2027-04-10',
        outcome: '',
        linked: 'no',
        appellantName: 'Lee Abbott',
      },
      at('2027-04-10'),
    )
    expect(sent).toMatchObject({ ok: true })
    const [appeal] = await handle.db
      .select({ untimely: appealNodes.untimely })
      .from(appealNodes)
      .where(eq(appealNodes.parentId, nodeId))
    expect(appeal).toEqual({ untimely: false })
  })
})
