import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { getPublished } from '@/features/config/store'
import { recordInspectionResult } from '@/features/inspections/recordResult'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  INSPECTION_NOW,
  type InspectionWorld,
  passingItems,
  RESULT_NOW,
  scheduledInspection,
  setupInspectionWorld,
} from '@/test/inspectionFixtures'
import {
  XX_BP_COMPLETENESS_KEY,
  XX_BP_VALIDITY_KEY,
  XX_EVENT_RULES,
} from '@/test/packs/xx/eventRules'

const signal = new AbortController().signal
const FINAL_CLOSES_TYPE = 'FCP'

let handle: TestDb
let w: InspectionWorld

beforeAll(async () => {
  handle = await makeTestDb()
  w = await setupInspectionWorld(handle.db)
  setActivePackForTest(XX_EVENT_RULES)
  const electrical = await getPublished(handle.db, 'application_type', 'EL', signal)
  const body = electrical?.body as ApplicationTypeBody
  await saveAndPublish(handle.db, w.world.admin, 'application_type', FINAL_CLOSES_TYPE, {
    ...body,
    key: FINAL_CLOSES_TYPE,
    label: 'Final closes permit',
    prefix: 'FC',
    classification: 'xx.building_permit',
    bindings: ['xx.bp.decision', XX_BP_VALIDITY_KEY, XX_BP_COMPLETENESS_KEY],
    workflow: {
      ...body.workflow,
      switches: {},
      allowsDirectIssue: false,
      closesOn: 'final_inspection_passed',
    },
  })
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a passed final inspection on a pinned permit', () => {
  it('closes the permit by the close move', async () => {
    const made = await makeApplication(
      handle.db,
      w.world,
      { state: 'issued', issuedOn: '2027-06-20' },
      INSPECTION_NOW,
      FINAL_CLOSES_TYPE,
    )
    const id = await scheduledInspection(handle.db, w.inspector, made.applicationId, 'final')
    const items = await passingItems(handle.db, made.applicationId, 'final')
    const [inspection] = await handle.db.query.inspections.findMany({
      where: (i, { eq: equals }) => equals(i.id, id),
    })
    const recorded = await recordInspectionResult(
      handle.db,
      w.inspector,
      {
        inspectionId: id,
        expectedRowVersion: inspection?.rowVersion ?? 0,
        result: 'passed',
        items,
      },
      signal,
      { now: RESULT_NOW },
    )
    expect(recorded.ok).toBe(true)
    const [row] = await handle.db
      .select()
      .from(applications)
      .where(eq(applications.id, made.applicationId))
    expect(row).toMatchObject({ state: 'closed', closureReason: 'final_inspection_passed' })
    const moves = await caseTransitionsFor(handle.db, {
      kind: 'application',
      id: made.applicationId,
    })
    expect(moves.at(-1)).toMatchObject({ transitionKey: 'close' })
  })
})
