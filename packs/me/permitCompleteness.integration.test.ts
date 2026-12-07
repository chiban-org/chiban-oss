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
import { staffWith } from '@/test/staffUsers'
import type { CivilDate } from '@/types/civilDate'
import { ME_PACK } from './index'

const signal = new AbortController().signal
const RECEIVED = '2027-03-01'
const COMPLETED = '2027-03-03'
const IMPORTED_AT = new Date('2027-06-01T16:00:00Z')

const SPLITS = [
  { lifecycle: 'me.permit', starter: 'me.starter.sign' },
  { lifecycle: 'me.plumbing_permit', starter: 'me.starter.internal_plumbing' },
  { lifecycle: 'me.building_permit', starter: 'me.starter.building' },
]

let handle: TestDb
let world: PermitWorld
let store: ObjectStore
const typeOf = new Map<string, string>()

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  store = (await makeTestStore()).store
  setActivePackForTest(ME_PACK)
  for (const { starter } of SPLITS) {
    const adopted = await adoptStarter(handle.db, world.admin, starter, signal)
    if (!adopted.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(adopted.error))
    const typeKey = ME_PACK.starters.find((s) => s.id === starter)?.applicationType.key ?? ''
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

describe('a Maine internal plumbing permit found complete', () => {
  it('is still issued at the counter', async () => {
    const permit = await submittedPermit('me.starter.internal_plumbing')
    expect(await markedComplete(permit)).toMatchObject({ ok: true })
    const issued = await issueAtCounter(handle.db, {
      applicationId: permit.id,
      issuer: await staffWith(handle.db, ['plumbing_inspector']),
      staff: world.staff,
      admin: world.admin,
      on: COMPLETED as CivilDate,
      now: at(COMPLETED),
      store,
    })
    expect(issued).toMatchObject({ ok: true })
    expect(await permitOf(permit)).toMatchObject({ state: 'issued', completedDate: COMPLETED })
  })

  it('imports from cutover as submitted with its finding', async () => {
    const columns = [
      'legacy_number',
      'application_type_key',
      'parcel_id_format',
      'parcel_id',
      'project_title',
      'applicant_name',
      'state',
      'received_date',
      'completed_date',
      'field.description',
    ]
    const values = [
      'MP-1',
      typeOf.get('me.starter.internal_plumbing') ?? '',
      'gis12',
      '007001000000',
      'Kitchen fixtures',
      'Pat Applicant',
      'submitted',
      RECEIVED,
      COMPLETED,
      'Kitchen fixtures',
    ]
    const bytes = new TextEncoder().encode(
      [columns.join(','), values.map((v) => `"${v}"`).join(',')].join('\n'),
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
