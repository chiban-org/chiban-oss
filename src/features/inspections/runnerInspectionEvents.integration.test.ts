import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { startClocksFor } from '@/features/clocks/startClocks'
import { getPublished } from '@/features/config/store'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  INSPECTION_NOW,
  type InspectionWorld,
  setupInspectionWorld,
} from '@/test/inspectionFixtures'
import { XX_BP_COMPLETENESS_KEY, XX_BP_VALIDITY_KEY } from '@/test/packs/xx/eventRules'
import {
  XX_BP_COMMENCEMENT_KEY,
  XX_INSPECTION_RECORDED_RULES,
} from '@/test/packs/xx/inspectionRecordedRules'
import { clockRows, recordRoughInspection } from '@/test/triggerClockFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const ISSUED = '2027-06-20' as CivilDate
const RUNNER_TYPE = 'RBP'

let handle: TestDb
let w: InspectionWorld

beforeAll(async () => {
  handle = await makeTestDb()
  w = await setupInspectionWorld(handle.db)
  setActivePackForTest(XX_INSPECTION_RECORDED_RULES)
  const electrical = await getPublished(handle.db, 'application_type', 'EL', signal)
  const body = electrical?.body as ApplicationTypeBody
  await saveAndPublish(handle.db, w.world.admin, 'application_type', RUNNER_TYPE, {
    ...body,
    key: RUNNER_TYPE,
    label: 'Runner building permit',
    prefix: 'RB',
    classification: 'xx.building_permit',
    bindings: [
      'xx.bp.decision',
      XX_BP_VALIDITY_KEY,
      XX_BP_COMPLETENESS_KEY,
      XX_BP_COMMENCEMENT_KEY,
    ],
    workflow: { ...body.workflow, switches: {}, allowsDirectIssue: false },
  })
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function issuedRunnerPermit(): Promise<string> {
  const made = await makeApplication(
    handle.db,
    w.world,
    { state: 'issued', issuedOn: ISSUED },
    INSPECTION_NOW,
    RUNNER_TYPE,
  )
  await handle.db.transaction((tx) =>
    startClocksFor(tx, made.applicationId, 'permit_issued', ISSUED, signal),
  )
  return made.applicationId
}

async function clockOf(applicationId: string, ruleKey: string) {
  return (await clockRows(handle.db, applicationId)).find((c) => c.ruleKey === ruleKey)
}

const validity = (applicationId: string) => clockOf(applicationId, XX_BP_VALIDITY_KEY)

async function eventKeys(applicationId: string): Promise<string[]> {
  return (await caseEventsFor(handle.db, { kind: 'application', id: applicationId })).map(
    (e) => e.key,
  )
}

describe('an inspection result on a runner permit', () => {
  it('writes no inspection_passed event and leaves the validity clock running on a failure', async () => {
    const applicationId = await issuedRunnerPermit()
    expect((await validity(applicationId))?.status).toBe('running')
    await recordRoughInspection(handle.db, w, applicationId, 'failed')
    expect(await eventKeys(applicationId)).not.toContain('inspection_passed')
    expect((await validity(applicationId))?.status).toBe('running')
  })

  it('writes inspection_recorded on a failure and meets a clock met by any recorded result', async () => {
    const applicationId = await issuedRunnerPermit()
    await recordRoughInspection(handle.db, w, applicationId, 'failed')
    expect(await eventKeys(applicationId)).toContain('inspection_recorded')
    expect(await clockOf(applicationId, XX_BP_COMMENCEMENT_KEY)).toMatchObject({
      status: 'met',
      metOn: '2027-07-07',
    })
  })

  it('writes inspection_passed and meets the validity clock on a pass', async () => {
    const applicationId = await issuedRunnerPermit()
    await recordRoughInspection(handle.db, w, applicationId, 'passed')
    expect(await eventKeys(applicationId)).toEqual(
      expect.arrayContaining(['inspection_passed', 'inspection_recorded']),
    )
    expect(await validity(applicationId)).toMatchObject({ status: 'met', metOn: '2027-07-07' })
  })
})
