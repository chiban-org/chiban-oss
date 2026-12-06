import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, clocks } from '@/db/schema'
import { importRow } from '@/features/cutover/importRow'
import type { CutoverRow } from '@/features/cutover/parseRows'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { issuedPermit, publishReviewlessPermit } from '@/test/laterCallerFixtures'
import { XX_INTAKE_LIFECYCLES } from '@/test/packs/xx/intakeLifecycles'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_INTAKE_LIFECYCLES)
  await publishReviewlessPermit(handle.db, world)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function lastMove(target: CaseRef) {
  return (await caseTransitionsFor(handle.db, target)).at(-1)
}

async function imported(patch: Partial<CutoverRow>): Promise<CaseRef> {
  const result = await handle.db.transaction((tx) =>
    importRow(
      tx,
      world.staff,
      { ...ROW, parcelId: world.parcelId, ...patch },
      'sha',
      signal,
      at('2027-06-01'),
    ),
  )
  expect(result.ok).toBe(true)
  return { kind: 'application', id: result.ok ? result.value.applicationId : '' }
}

async function movesOf(target: CaseRef) {
  return (await caseTransitionsFor(handle.db, target)).map((m) => [m.transitionKey, m.effectiveOn])
}

async function rowOf(target: CaseRef) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
  return row
}

async function validityClock(target: CaseRef) {
  return (await handle.db.select().from(clocks).where(eq(clocks.caseId, target.id))).filter(
    (c) => c.ruleKey === 'xx.bp.validity',
  )
}

const ROW: CutoverRow = {
  line: 2,
  legacyNumber: 'L-1',
  applicationTypeKey: 'REV',
  parcelFormat: undefined,
  parcelId: '',
  projectTitle: 'Old shed',
  applicantName: 'Pat Applicant',
  applicantEmail: undefined,
  ownerName: undefined,
  contractorName: undefined,
  contractorEmail: undefined,
  contractorLicenseNumber: undefined,
  state: 'issued',
  receivedDate: d('2027-01-04'),
  completedDate: null,
  decidedOn: d('2027-01-20'),
  issuedOn: d('2027-01-25'),
  feesPaid: false,
  priorReceiptRef: '',
  fields: { classification: 'residential' },
  errors: [],
}

describe('the expiry sweep and the cutover import on pinned cases', () => {
  it('expires a lapsed permit on the day the job runs', async () => {
    const permit = await issuedPermit(handle.db, world)
    const ran = await runJob(handle.db, clocksDailyJob, { today: d('2027-09-13') }, signal)
    expect(ran).toMatchObject({ ok: true })
    expect(await lastMove(permit)).toMatchObject({
      transitionKey: 'expire',
      effectiveOn: '2027-09-13',
      decidedBy: { kind: 'reserved', actor: 'operation_of_law' },
    })
    expect(await validityClock(permit)).toEqual([
      expect.objectContaining({ status: 'lapsed', metOn: null, currentDue: '2027-09-08' }),
    ])
    const [row] = await handle.db.select().from(applications).where(eq(applications.id, permit.id))
    expect(row).toMatchObject({ state: 'expired', stateCategory: 'closed_other' })
    const expired = (await caseEventsFor(handle.db, permit)).filter(
      (e) => e.key === 'permit_expired',
    )
    expect(expired).toEqual([
      expect.objectContaining({ effectiveOn: '2027-09-13', source: 'reserved' }),
    ])
  })

  it('imports a cutover row into issued, dating each move by the state it enters', async () => {
    const id = await imported({})
    expect(await movesOf(id)).toEqual([
      ['complete', '2027-01-04'],
      ['decide', '2027-01-20'],
      ['issue', '2027-01-25'],
    ])
    expect(await rowOf(id)).toMatchObject({
      state: 'issued',
      decidedOn: '2027-01-20',
      issuedOn: '2027-01-25',
    })
  })

  it('carries on from the completeness move the import already made', async () => {
    const id = await imported({ completedDate: d('2027-01-08') })
    expect(await movesOf(id)).toEqual([
      ['complete', '2027-01-08'],
      ['decide', '2027-01-20'],
      ['issue', '2027-01-25'],
    ])
    expect(await rowOf(id)).toMatchObject({ state: 'issued' })
  })

  it('refuses a row whose state the lifecycle lacks', async () => {
    const refused = await handle.db.transaction((tx) =>
      importRow(
        tx,
        world.staff,
        { ...ROW, applicationTypeKey: 'REV', parcelId: world.parcelId, state: 'archived' as never },
        'sha',
        signal,
        at('2027-06-01'),
      ),
    )
    expect(refused).toEqual({ ok: false, error: ['State archived is not a state of xx.permit.'] })
  })
})
