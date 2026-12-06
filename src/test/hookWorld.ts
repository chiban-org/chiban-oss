import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { StatePack } from '@/features/packs/schema'
import { makeApplication } from '@/test/applicationFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { type LifecycleWorld, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_CHALLENGE_TYPE } from '@/test/packs/xx/childLifecycle'
import { XX_CHALLENGE_TYPE_KEY } from '@/test/packs/xx/hookKeys'
import { XX_HOOK_PACK, XX_HOOK_TYPE, XX_HOOK_TYPE_KEY } from '@/test/packs/xx/hookLifecycle'

const signal = new AbortController().signal

export async function setupHookWorld(
  db: Db,
  pack: StatePack = XX_HOOK_PACK,
): Promise<LifecycleWorld> {
  const world = await setupLifecycleWorld(db, pack)
  await saveAndPublish(db, world.admin, 'application_type', XX_HOOK_TYPE_KEY, XX_HOOK_TYPE)
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    XX_CHALLENGE_TYPE_KEY,
    XX_CHALLENGE_TYPE,
  )
  return world
}

export async function draftHookCase(
  db: Db,
  world: LifecycleWorld,
  now: Date = new Date('2027-03-02T15:00:00Z'),
  typeKey: string = XX_HOOK_TYPE_KEY,
): Promise<CaseRef> {
  const made = await makeApplication(db, world, {}, now, typeKey)
  return { kind: 'application', id: made.applicationId }
}

export async function openHookCase(
  db: Db,
  world: LifecycleWorld,
  receivedOn: string,
  typeKey: string = XX_HOOK_TYPE_KEY,
): Promise<CaseRef> {
  const now = new Date(`${receivedOn}T12:00:00Z`)
  const ref = await draftHookCase(db, world, now, typeKey)
  const app = await loadApplicationContext(db, ref.id, signal)
  const submitted = await submitApplication(
    db,
    world.applicant,
    {
      applicationId: ref.id,
      values: { classification: 'residential' },
      attestation: { statementSha256: attestationHash(app?.typeBody.attestationText ?? '') },
    },
    signal,
    now,
  )
  if (!submitted.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `submit failed: ${JSON.stringify(submitted.error)}`)
  }
  return ref
}
