import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, operationOfLawOutcomes } from '@/db/schema'
import { fireAutomaticOutcomes } from '@/features/applications/operationOfLaw'
import { startClocksFor } from '@/features/clocks/startClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { markOverdue } from '@/jobs/clocksDaily'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { clockRows, nodesOf } from '@/test/mapAmendmentSteps'
import { XX_FINAL_PROBE_RULE } from '@/test/packs/xx/mapAmendment'
import { XX_AUTOMATIC_KEY, XX_OPERATION_OF_LAW } from '@/test/packs/xx/operationOfLaw'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const PROBE = { ...XX_FINAL_PROBE_RULE, key: 'xx.final.any_probe', onlyWhen: undefined }
const PACK: StatePack = {
  ...XX_OPERATION_OF_LAW,
  manifest: {
    ...XX_OPERATION_OF_LAW.manifest,
    rules: [...XX_OPERATION_OF_LAW.manifest.rules, PROBE],
  },
  ruleAreas: [{ title: 'All rules', rules: [...XX_OPERATION_OF_LAW.manifest.rules, PROBE] }],
}

function runDaily(db: TestDb['db'], today: string) {
  return db.transaction(async (tx) => {
    await markOverdue(tx, today as CivilDate)
    return await fireAutomaticOutcomes(tx, today as CivilDate, signal)
  })
}

let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  setActivePackForTest(PACK)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    'BPX',
    appTypeBody({
      key: 'BPX',
      prefix: 'BX',
      classification: 'xx.building_permit',
      bindings: [XX_AUTOMATIC_KEY, PROBE.key],
    }),
  )
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the refusal path under final_action_taken', () => {
  it('keeps the refusal path and starts final_action_taken on its fired date', async () => {
    const app = await makeApplication(
      handle.db,
      world,
      { state: 'under_review' },
      new Date('2027-04-15T15:00:00Z'),
      'BPX',
    )
    await handle.db.transaction((tx) =>
      startClocksFor(
        tx,
        app.applicationId,
        'application_completed',
        '2027-03-01' as CivilDate,
        signal,
      ),
    )
    expect(await runDaily(handle.db, '2027-03-23')).toMatchObject({ fired: [app.applicationId] })
    const [row] = await handle.db
      .select()
      .from(operationOfLawOutcomes)
      .where(eq(operationOfLawOutcomes.applicationId, app.applicationId))
    expect(row).toMatchObject({
      result: 'refused',
      dueOn: '2027-03-22',
      firedOn: '2027-03-23',
      legalEffectiveOn: null,
    })
    const actions = await handle.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.entityId, app.applicationId))
    expect(actions.map((a) => a.action)).toContain('application.deemed_refusal')
    expect(await nodesOf(handle.db, app.applicationId)).toEqual([
      { kind: 'administrative_decision', occurredOn: '2027-03-23', outcome: 'denied' },
    ])
    expect(await clockRows(handle.db, app.applicationId, PROBE.key)).toMatchObject([
      { startDate: '2027-03-23' },
    ])
  })
})
