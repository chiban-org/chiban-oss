import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, clocks } from '@/db/schema'
import { importRow } from '@/features/cutover/importRow'
import type { CutoverRow } from '@/features/cutover/parseRows'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishReviewlessPermit } from '@/test/laterCallerFixtures'
import { XX_INTAKE_LIFECYCLES } from '@/test/packs/xx/intakeLifecycles'
import { postAction } from '@/test/panelForm'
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

const ROW: CutoverRow = {
  line: 2,
  legacyNumber: 'L-7',
  applicationTypeKey: 'REV',
  parcelFormat: undefined,
  parcelId: '',
  projectTitle: 'Porch addition',
  applicantName: 'Pat Applicant',
  applicantEmail: undefined,
  ownerName: undefined,
  contractorName: undefined,
  contractorEmail: undefined,
  contractorLicenseNumber: undefined,
  state: 'under_review',
  receivedDate: d('2027-05-10'),
  completedDate: null,
  decidedOn: null,
  issuedOn: null,
  feesPaid: false,
  priorReceiptRef: '',
  fields: { classification: 'residential' },
  errors: [],
}

async function importedUnderReview(): Promise<string> {
  const result = await handle.db.transaction((tx) =>
    importRow(
      tx,
      world.staff,
      { ...ROW, parcelId: world.parcelId },
      'sha',
      signal,
      at('2027-06-01'),
    ),
  )
  expect(result.ok).toBe(true)
  return result.ok ? result.value.applicationId : ''
}

describe('a permit carried into review by cutover without a completeness finding', () => {
  it('can be found complete later, which starts its decision clock', async () => {
    const applicationId = await importedUnderReview()
    const { markCompleteAction } = await import(
      '@/app/(staff)/staff/applications/[applicationId]/actions'
    )
    const sent = await postAction(
      handle.db,
      world.staff,
      markCompleteAction,
      { applicationId, completedDate: '2027-06-02' },
      at('2027-06-02'),
    )
    expect(sent).toMatchObject({ ok: true })
    const [row] = await handle.db
      .select({ state: applications.state, completedDate: applications.completedDate })
      .from(applications)
      .where(eq(applications.id, applicationId))
    expect(row).toEqual({ state: 'under_review', completedDate: '2027-06-02' })
    expect(
      await handle.db
        .select({ status: clocks.status, startDate: clocks.startDate })
        .from(clocks)
        .where(and(eq(clocks.caseId, applicationId), eq(clocks.ruleKey, 'xx.bp.decision'))),
    ).toEqual([{ status: 'running', startDate: '2027-06-02' }])
  })
})
