import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { markComplete } from '@/features/building/completeness'
import { adoptStarter } from '@/features/config/adoptStarter'
import { importCutoverCsv } from '@/features/cutover/importCutover'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { issueAtCounter } from '@/test/counterIssue'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import { KY_PACK } from './index'

const signal = new AbortController().signal
const RECEIVED = '2027-03-01'
const COMPLETED = '2027-03-03'
const IMPORTED_AT = new Date('2027-06-01T16:00:00Z')

const SPLITS = [
  { lifecycle: 'ky.permit', starter: 'ky.starter.building_commercial' },
  { lifecycle: 'ky.electrical_permit', starter: 'ky.starter.electrical' },
]

let handle: TestDb
let world: PermitWorld
let store: ObjectStore
const typeOf = new Map<string, string>()

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  store = (await makeTestStore()).store
  setActivePackForTest(KY_PACK)
  for (const { starter } of SPLITS) {
    const adopted = await adoptStarter(handle.db, world.admin, starter, signal)
    if (!adopted.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(adopted.error))
    const typeKey = KY_PACK.starters.find((s) => s.id === starter)?.applicationType.key ?? ''
    typeOf.set(starter, typeKey)
  }
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function submittedPermit(starter: string): Promise<CaseRef> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'submitted', receivedDate: RECEIVED },
    at(RECEIVED),
    typeOf.get(starter),
  )
  return { kind: 'application', id: made.applicationId }
}

async function permitOf(ref: CaseRef) {
  const [row] = await handle.db
    .select({
      state: applications.state,
      completedDate: applications.completedDate,
      lifecycleKey: applications.lifecycleKey,
    })
    .from(applications)
    .where(eq(applications.id, ref.id))
  return row
}

function markedComplete(ref: CaseRef) {
  return markComplete(
    handle.db,
    world.admin,
    { applicationId: ref.id, completedDate: COMPLETED as CivilDate },
    signal,
    at(COMPLETED),
  )
}

describe.each(SPLITS)('the completeness finding on $lifecycle, as on core states', (split) => {
  it('records the finding while the permit stays submitted', async () => {
    const permit = await submittedPermit(split.starter)
    expect(await markedComplete(permit)).toMatchObject({ ok: true })
    expect(await permitOf(permit)).toEqual({
      state: 'submitted',
      completedDate: COMPLETED,
      lifecycleKey: split.lifecycle,
    })
  })

  it('starts review through the panel without a finding', async () => {
    const permit = await submittedPermit(split.starter)
    const started = await submitPanelForm(
      handle.db,
      world.admin,
      permit,
      'start_review',
      {},
      at(COMPLETED),
    )
    expect(started).toMatchObject({ ok: true })
    expect(await permitOf(permit)).toMatchObject({ state: 'under_review', completedDate: null })
  })
})

describe('a Kentucky electrical permit found complete', () => {
  it('is still issued at the counter', async () => {
    const permit = await submittedPermit('ky.starter.electrical')
    expect(await markedComplete(permit)).toMatchObject({ ok: true })
    const issued = await issueAtCounter(handle.db, {
      applicationId: permit.id,
      issuer: world.staff,
      staff: world.staff,
      admin: world.admin,
      on: COMPLETED as CivilDate,
      now: at(COMPLETED),
      store,
    })
    expect(issued).toMatchObject({ ok: true })
    expect(await permitOf(permit)).toMatchObject({ state: 'issued', completedDate: COMPLETED })
  })
})

describe('a Kentucky commercial building permit found complete', () => {
  it('imports from cutover as submitted with its finding', async () => {
    const row: Record<string, string> = {
      legacy_number: 'BC-1',
      application_type_key: typeOf.get('ky.starter.building_commercial') ?? '',
      parcel_id_format: 'gis12',
      parcel_id: '007001000000',
      project_title: 'Store addition',
      applicant_name: 'Pat Applicant',
      state: 'submitted',
      received_date: RECEIVED,
      completed_date: COMPLETED,
      'field.description': 'Retail addition',
      'field.stories': '2',
      'field.floor_area_sq_ft': '4200',
      'field.occupancy_group': 'M',
      'field.occupant_load': '60',
      'field.church': 'no',
      'field.frozen_food_locker_plant': 'no',
    }
    const bytes = new TextEncoder().encode(
      [
        Object.keys(row).join(','),
        Object.values(row)
          .map((v) => `"${v}"`)
          .join(','),
      ].join('\n'),
    )
    const result = await importCutoverCsv(
      handle.db,
      world.admin,
      { bytes, dryRun: false, now: IMPORTED_AT },
      signal,
    )
    if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, result.error)
    const [line] = result.value.rows
    expect(line?.errors).toEqual([])
    const [app] = await handle.db
      .select({ state: applications.state, completedDate: applications.completedDate })
      .from(applications)
      .where(eq(applications.number, line?.applicationNumber ?? ''))
    expect(app).toEqual({ state: 'submitted', completedDate: COMPLETED })
  })
})
