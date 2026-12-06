import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import {
  amendApplication,
  attestationHash,
  submitApplication,
} from '@/features/applications/submitApplication'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const COMPLETED_ON = '2027-03-03' as CivilDate

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function submittedPermit(): Promise<CaseRef> {
  const { applicationId } = await makeApplication(handle.db, world, {}, at('2027-03-02'))
  const app = await loadApplicationContext(handle.db, applicationId, signal)
  const submitted = await submitApplication(
    handle.db,
    world.applicant,
    {
      applicationId,
      values: { classification: 'residential' },
      attestation: { statementSha256: attestationHash(app?.typeBody.attestationText ?? '') },
    },
    signal,
    at('2027-03-02'),
  )
  expect(submitted.ok).toBe(true)
  return { kind: 'application', id: applicationId }
}

async function rowOf(id: string) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, id))
  return row
}

describe('an amendment that waited on the case lock', () => {
  it('is refused once the review move it waited on takes a pinned permit out of intake', async () => {
    const ref = await submittedPermit()
    const before = await rowOf(ref.id)
    expect(before).toMatchObject({ state: 'submitted', stateCategory: 'intake' })
    const held = await holdOpen(handle.db, async (tx) => {
      const moved = await runMove(
        tx,
        {
          case: ref,
          transitionKey: 'complete',
          expectedRowVersion: before?.rowVersion ?? 0,
          payload: { [STEP_TYPES.completeness.dateKey]: COMPLETED_ON },
          effectiveOn: COMPLETED_ON,
          decidedBy: { kind: 'person', userId: world.staff.userId },
          recordedBy: world.staff,
        },
        signal,
        at(COMPLETED_ON),
      )
      expect(moved).toMatchObject({ ok: true })
    })
    const amend = amendApplication(
      handle.db,
      world.applicant,
      { applicationId: ref.id, values: { classification: 'nonresidential' } },
      signal,
    )
    expect(await blockedOrSettled(handle.db, amend).finally(() => held.commit())).toBe('blocked')
    expect(await amend).toEqual({ ok: false, error: 'forbidden' })
    expect(await rowOf(ref.id)).toMatchObject({
      state: 'under_review',
      stateCategory: 'open',
      values: { classification: 'residential' },
    })
    expect((await caseTransitionsFor(handle.db, ref)).map((t) => t.transitionKey)).toContain(
      'complete',
    )
  })
})
