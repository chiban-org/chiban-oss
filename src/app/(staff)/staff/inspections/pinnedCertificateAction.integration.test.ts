import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { applications } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { getPublished } from '@/features/config/store'
import { recordInspectionResult } from '@/features/inspections/recordResult'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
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
import { makeTestStore } from '@/test/objectStore'
import {
  XX_BP_COMPLETENESS_KEY,
  XX_BP_VALIDITY_KEY,
  XX_EVENT_RULES,
} from '@/test/packs/xx/eventRules'
import { postAction } from '@/test/panelForm'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const signal = new AbortController().signal
const CO_TYPE = 'COP'

let handle: TestDb
let w: InspectionWorld

beforeAll(async () => {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  w = await setupInspectionWorld(handle.db)
  setActivePackForTest(XX_EVENT_RULES)
  const electrical = await getPublished(handle.db, 'application_type', 'EL', signal)
  const body = electrical?.body as ApplicationTypeBody
  await saveAndPublish(handle.db, w.world.admin, 'application_type', CO_TYPE, {
    ...body,
    key: CO_TYPE,
    label: 'Certificate closes permit',
    prefix: 'CP',
    classification: 'xx.building_permit',
    bindings: ['xx.bp.decision', XX_BP_VALIDITY_KEY, XX_BP_COMPLETENESS_KEY],
    workflow: {
      ...body.workflow,
      switches: {},
      allowsDirectIssue: false,
      closesOn: 'certificate_of_occupancy',
    },
  })
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function passedFinal(applicationId: string): Promise<void> {
  const id = await scheduledInspection(handle.db, w.inspector, applicationId, 'final')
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
      items: await passingItems(handle.db, applicationId, 'final'),
    },
    signal,
    { now: RESULT_NOW },
  )
  expect(recorded.ok).toBe(true)
}

it('closes a pinned permit by the close move when the certificate form is posted', async () => {
  const made = await makeApplication(
    handle.db,
    w.world,
    { state: 'issued', issuedOn: '2027-06-20' },
    INSPECTION_NOW,
    CO_TYPE,
  )
  await passedFinal(made.applicationId)
  const [before] = await handle.db
    .select()
    .from(applications)
    .where(eq(applications.id, made.applicationId))
  expect(before?.lifecycleKey).toBe('xx.permit')
  const posted = await postAction(
    handle.db,
    w.world.staff,
    (await import('./actions')).issueCertificateAction,
    {
      applicationId: made.applicationId,
      issuedOn: '2027-07-08',
      expectedRowVersion: String(before?.rowVersion ?? 0),
    },
    new Date('2027-07-08T16:00:00Z'),
  )
  expect(posted).toMatchObject({ ok: true })
  const [row] = await handle.db
    .select()
    .from(applications)
    .where(eq(applications.id, made.applicationId))
  expect(row).toMatchObject({ state: 'closed', closureReason: 'certificate_of_occupancy' })
  const moves = await caseTransitionsFor(handle.db, { kind: 'application', id: made.applicationId })
  expect(moves.map((m) => [m.transitionKey, m.effectiveOn])).toEqual([['close', '2027-07-08']])
})
