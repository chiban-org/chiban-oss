import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { answersFor } from '@/features/determinations/answers'
import { recordDetermination } from '@/features/determinations/record'
import { loadStandaloneDeterminations } from '@/features/determinations/standaloneForms'
import { setActivePackForTest } from '@/features/packs/registry'
import { startApplication } from '@/features/portal/drafts'
import { makeTestDb, type TestDb } from '@/test/db'
import { KY_BOA_SUITE } from '@/test/kyBoardOfAdjustmentFixtures'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { atSuiteTime, useSuiteClock } from '@/test/packSuite/clock'
import { type SuiteWorld, submitScenario, suiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const PLAN_REVIEW = 'ky.state_plan_review'
let handle: TestDb
let world: SuiteWorld

useSuiteClock()
beforeEach(async () => {
  handle = await makeTestDb()
  world = await suiteWorld(handle.db, KY_BOA_SUITE)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function commercialPermit() {
  return await submitScenario(handle.db, world, {
    typeKey: 'BP',
    receivedOn: d('2027-03-01'),
    values: { classification: 'nonresidential' },
  })
}

async function stateReview(applicationId: string, reference: string | null) {
  return await recordDetermination(
    handle.db,
    world.staff,
    {
      applicationId,
      key: PLAN_REVIEW,
      answer: 'state_review',
      reason: '',
      supplierKey: null,
      reference,
    },
    signal,
    atSuiteTime(d('2027-03-02')),
  )
}

describe('a Kentucky commercial building permit', () => {
  it('asks whether the state reviews the plans', async () => {
    const id = await commercialPermit()
    const panel = await loadStandaloneDeterminations(handle.db, world.staff, id, signal)
    const view = panel?.determinations.find((v) => v.key === PLAN_REVIEW)
    expect(view?.label).toBe('State plan review')
    expect(view?.recordedText).toBeNull()
    expect(view?.missingText).toBe(
      'Whether the state or the local government reviews the plans has not been recorded.',
    )
    expect(view?.answers.map((a) => a.label)).toContain(
      "Local review under the town's written agreement with the Department of Housing, Buildings and Construction (KRS 198B.060(2)(c), (5))",
    )
  })

  it('refuses state review without the department reference and stores it with one', async () => {
    const id = await commercialPermit()
    expect(await stateReview(id, null)).toEqual({ ok: false, error: 'reference_required' })
    expect((await stateReview(id, 'DHBC-2027-0142')).ok).toBe(true)
    expect(
      (await answersFor(handle.db, id)).map((a) => [a.determinationKey, a.answer, a.reference]),
    ).toEqual([[PLAN_REVIEW, 'state_review', 'DHBC-2027-0142']])
  })
})

describe('a Kentucky single-family permit', () => {
  it('cannot be filed until the town adopts single-family permits', async () => {
    const start = () =>
      startApplication(
        handle.db,
        world.applicant,
        { parcelId: world.parcelId, applicationTypeKey: 'SF' },
        signal,
      )
    expect(await start()).toEqual({ ok: false, error: 'not_published' })
    await publishLocalOptions(handle.db, world.admin, { single_family_permits: true })
    expect((await start()).ok).toBe(true)
  })
})
