import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { performanceGuarantees } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, openSiteReview } from '@/test/lifecycleFixtures'
import { applicationDocument } from '@/test/mapAmendmentSteps'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import { XX_GUARANTEE_WAIT, XX_GUARANTEES } from '@/test/packs/xx/vocabulary/stepsGuarantee'
import { submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

function record(key: string, entries: Record<string, string>, day: string) {
  return submitPanelForm(handle.db, world.staff, ref, key, entries, at16(day))
}

async function guarantees() {
  return (
    await handle.db
      .select()
      .from(performanceGuarantees)
      .where(eq(performanceGuarantees.caseId, ref.id))
  ).map((g) => [g.kind, g.amountCents, g.heldCents, g.postedOn, g.expiresOn, g.releasedOn])
}

async function posted() {
  expect(await record('take_up', { acted_on: '2027-03-01' }, '2027-03-01')).toMatchObject({
    ok: true,
  })
  expect(await record('require_guarantee', { acted_on: '2027-03-01' }, '2027-03-01')).toMatchObject(
    { ok: true },
  )
  expect((await activeHolds(handle.db, ref)).map((h) => h.holdKind)).toEqual([XX_GUARANTEE_WAIT])
  const documentId = await applicationDocument(handle.db, ref.id, 'Performance bond')
  const post = await record(
    'post_guarantee',
    {
      posted_on: '2027-03-01',
      kind: 'bond',
      amount_cents: '500000',
      surety: 'Vellmora Surety Company',
      expires_on: '2028-03-01',
      document_id: documentId,
    },
    '2027-03-01',
  )
  expect(post).toMatchObject({ ok: true })
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, XX_GUARANTEES)
  ref = await openSiteReview(handle.db, world, '2027-03-01')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('performance guarantees (Vellmora Permit Act 54)', () => {
  it('offers the case documents as the guarantee document', async () => {
    expect(await record('take_up', { acted_on: '2027-03-01' }, '2027-03-01')).toMatchObject({
      ok: true,
    })
    const documentId = await applicationDocument(handle.db, ref.id, 'Performance bond')
    const panel = await loadCasePanel(handle.db, ref, world.staff, signal, at16('2027-03-01'))
    const field = panel?.moves
      .find((m) => m.transitionKey === 'post_guarantee')
      ?.fields.find((f) => f.key === 'document_id')
    expect(field).toMatchObject({
      type: 'select',
      required: true,
      options: [{ value: documentId, label: 'Performance bond' }],
    })
  })

  it('posts a bond, which releases the hold waiting for it', async () => {
    await posted()
    expect(await guarantees()).toEqual([['bond', 500000, 500000, '2027-03-01', '2028-03-01', null]])
    expect(await activeHolds(handle.db, ref)).toEqual([])
  })

  it('releases a share of the original amount, refuses more than is held, then releases the rest', async () => {
    await posted()
    expect(await record('release_part', { acted_on: '2027-06-01' }, '2027-06-01')).toMatchObject({
      ok: true,
    })
    expect(await guarantees()).toEqual([['bond', 500000, 300000, '2027-03-01', '2028-03-01', null]])
    expect(await record('release_most', { acted_on: '2027-07-01' }, '2027-07-01')).toEqual({
      ok: false,
      error: moveProblemCopy('release_exceeds_held'),
    })
    expect(await guarantees()).toEqual([['bond', 500000, 300000, '2027-03-01', '2028-03-01', null]])
    expect(await record('release_rest', { acted_on: '2027-08-02' }, '2027-08-02')).toMatchObject({
      ok: true,
    })
    expect(await guarantees()).toEqual([
      ['bond', 500000, 0, '2027-03-01', '2028-03-01', '2027-08-02'],
    ])
  })
})
