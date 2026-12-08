import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type CaseRef, caseLabel } from '@/features/lifecycle/caseRef'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at16,
  eventRows,
  type LifecycleWorld,
  openSiteReview,
  sweep,
} from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import { XX_ITEMISED, XX_RESPONSE_COMPLETE } from '@/test/packs/xx/vocabulary/stepsItemised'
import { submitPanelForm } from '@/test/panelForm'

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

const REASONS = 'drainage | Runoff | VPA 50(2)\naccess | Gate | VPA 50(3)'

function record(key: string, entries: Record<string, string>, day: string) {
  return submitPanelForm(handle.db, world.staff, ref, key, { acted_on: day, ...entries }, at16(day))
}

async function disapproved() {
  expect(await record('take_up', {}, '2027-02-01')).toMatchObject({ ok: true })
  expect(await record('disapprove', { reasons: REASONS }, '2027-02-02')).toMatchObject({
    ok: true,
  })
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, XX_ITEMISED)
  ref = await openSiteReview(handle.db, world, '2027-02-01')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('itemised reasons and a response limited to them (Vellmora Permit Act 50)', () => {
  it('approves by law once the response addresses every reason', async () => {
    await disapproved()
    const addressed = 'drainage | Basin added\naccess | Gate moved'
    expect(await record('respond', { addressed }, '2027-02-05')).toMatchObject({ ok: true })
    expect(await eventRows(handle.db, ref)).toContainEqual([
      XX_RESPONSE_COMPLETE,
      '2027-02-05',
      'transition',
    ])
    expect((await sweep(handle.db, '2027-02-23')).fired).toEqual([caseLabel(ref)])
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'approved_on_response' })
  })

  it('leaves a response that answers part of the reasons to the sweep with no outcome', async () => {
    await disapproved()
    expect(
      await record('respond', { addressed: 'drainage | Basin added' }, '2027-02-05'),
    ).toMatchObject({ ok: true })
    expect((await eventRows(handle.db, ref)).map(([key]) => key)).not.toContain(
      XX_RESPONSE_COMPLETE,
    )
    expect(await sweep(handle.db, '2027-02-23')).toMatchObject({
      fired: [],
      noOutcome: [caseLabel(ref)],
    })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'response_review' })
  })

  it('refuses a reason without a citation and an answer to an item never raised', async () => {
    expect(await record('take_up', {}, '2027-02-01')).toMatchObject({ ok: true })
    expect(await record('disapprove', { reasons: 'drainage | Runoff' }, '2027-02-02')).toEqual({
      ok: false,
      error: moveProblemCopy('citation_required:drainage'),
    })
    expect(await record('disapprove', { reasons: REASONS }, '2027-02-02')).toMatchObject({
      ok: true,
    })
    expect(await record('respond', { addressed: 'parking | Added' }, '2027-02-05')).toEqual({
      ok: false,
      error: moveProblemCopy('not_in_earlier:parking'),
    })
  })
})
