import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadApplicationContext } from '@/features/applications/context'
import type { DocumentItem } from '@/features/applications/documentItemSchema'
import { acceptWithoutDocument } from '@/features/applications/documentItems'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { DECISION_STUDY, PLOT_PLAN } from '@/test/documentItemFixtures'
import { hookSteps } from '@/test/hookCaseSteps'
import { draftHookCase, openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_HOOK_TYPE, XX_HOOK_TYPE_KEY } from '@/test/packs/xx/hookLifecycle'

const signal = new AbortController().signal
const FILED_AT = new Date('2027-04-01T15:00:00Z')

let handle: TestDb
let world: LifecycleWorld
const steps = () => hookSteps(handle.db, world)

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function requireDocuments(documents: DocumentItem[]) {
  await saveAndPublish(handle.db, world.admin, 'application_type', XX_HOOK_TYPE_KEY, {
    ...XX_HOOK_TYPE,
    documents,
  })
}

async function accept(ref: CaseRef, itemKey: string) {
  const done = await acceptWithoutDocument(
    handle.db,
    world.staff,
    { applicationId: ref.id, itemKey, reason: 'Seen at the counter.' },
    signal,
  )
  expect(done.ok).toBe(true)
}

async function file(ref: CaseRef) {
  const app = await loadApplicationContext(handle.db, ref.id, signal)
  return await submitApplication(
    handle.db,
    world.applicant,
    {
      applicationId: ref.id,
      values: { classification: 'residential' },
      attestation: { statementSha256: attestationHash(app?.typeBody.attestationText ?? '') },
    },
    signal,
    FILED_AT,
  )
}

describe('document gates on a runner case', () => {
  it('refuses filing until the filing documents are provided, as the core path does', async () => {
    await requireDocuments([PLOT_PLAN])
    const ref = await draftHookCase(handle.db, world, FILED_AT)
    const refused = await file(ref)
    expect(refused.ok).toBe(false)
    expect(JSON.stringify(refused)).toContain('documents.to_file')
    expect(JSON.stringify(refused)).toContain('Documents not provided: Plot plan.')
    expect(await steps().rowOf(ref)).toMatchObject({ state: 'draft' })
    await accept(ref, PLOT_PLAN.key)
    expect((await file(ref)).ok).toBe(true)
  })

  it('refuses a decision until the decision documents are provided', async () => {
    await requireDocuments([DECISION_STUDY])
    const ref = await openHookCase(handle.db, world, '2027-04-01')
    const refused = await steps().tryMove(ref, 'grant', '2027-04-14')
    expect(refused.ok ? null : refused.error).toBe('condition_unmet')
    expect(await steps().rowOf(ref)).toMatchObject({ state: 'open' })
    await accept(ref, DECISION_STUDY.key)
    const granted = await steps().tryMove(ref, 'grant', '2027-04-14')
    expect(granted.ok ? null : granted.error).toBeNull()
  })

  it('leaves a refusal free of the decision documents', async () => {
    await requireDocuments([DECISION_STUDY])
    const ref = await openHookCase(handle.db, world, '2027-04-01')
    const refused = await steps().tryMove(ref, 'refuse', '2027-04-14')
    expect(refused.ok ? null : refused.error).toBeNull()
  })
})
