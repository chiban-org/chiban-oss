import { asc } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseCertificates } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, openSiteReview } from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import { XX_CERTIFICATES, XX_DEEMED_CERTIFICATE } from '@/test/packs/xx/vocabulary/stepsCertificate'
import { submitPanelForm } from '@/test/panelForm'

let handle: TestDb
let world: LifecycleWorld

function record(ref: CaseRef, key: string, day: string) {
  return submitPanelForm(handle.db, world.staff, ref, key, { acted_on: day }, at16(day))
}

async function underReview(): Promise<CaseRef> {
  const ref = await openSiteReview(handle.db, world, '2027-04-20')
  expect(await record(ref, 'take_up', '2027-04-20')).toMatchObject({ ok: true })
  return ref
}

async function certificates() {
  return (
    await handle.db.select().from(caseCertificates).orderBy(asc(caseCertificates.number))
  ).map((c) => [c.caseId, c.certificateKind, c.number, c.issuedOn])
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, XX_CERTIFICATES)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('numbered certificates issued by a move (Vellmora Permit Act 55)', () => {
  it('numbers each certificate by kind and year, and issues one of a kind per case', async () => {
    const first = await underReview()
    const second = await underReview()
    expect(await record(first, 'certify', '2027-04-28')).toMatchObject({ ok: true })
    expect(await record(second, 'certify', '2027-04-29')).toMatchObject({ ok: true })
    expect(await certificates()).toEqual([
      [first.id, XX_DEEMED_CERTIFICATE, 'XC-2027-1', '2027-04-28'],
      [second.id, XX_DEEMED_CERTIFICATE, 'XC-2027-2', '2027-04-29'],
    ])
    expect(await record(first, 'certify', '2027-04-30')).toEqual({
      ok: false,
      error: moveProblemCopy('certificate_exists'),
    })
    expect(await certificates()).toHaveLength(2)
  })
})
