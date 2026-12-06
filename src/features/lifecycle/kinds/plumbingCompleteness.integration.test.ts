import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { markComplete } from '@/features/building/completeness'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { filedCase, publishVariant } from '@/test/laterCallerFixtures'
import { XX_PERMIT_KEY } from '@/test/packs/xx/permitLifecycle'
import { xxPackWith } from '@/test/packs/xx/variants'
import { PLUMBING_CLASSIFICATION, PLUMBING_PACK } from '@/test/plumbingFixtures'
import { staffWith } from '@/test/staffUsers'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const TYPE = 'PLC'
const COMPLETED_ON = '2027-03-03' as CivilDate

const PINNED_PLUMBING_PACK = xxPackWith({
  roles: PLUMBING_PACK.manifest.roles,
  manifest: {
    classifications: PLUMBING_PACK.manifest.classifications.map((c) =>
      c.key === PLUMBING_CLASSIFICATION ? { ...c, lifecycleKey: XX_PERMIT_KEY } : c,
    ),
  },
})

let handle: TestDb
let world: AppLifecycleWorld
let plumber: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, PINNED_PLUMBING_PACK)
  await publishVariant(handle.db, world, TYPE, { classification: PLUMBING_CLASSIFICATION })
  plumber = await staffWith(handle.db, ['plumbing_inspector'])
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function complete(pinned: boolean) {
  const permit = await filedCase(handle.db, world, TYPE)
  if (!pinned) {
    await handle.db
      .update(applications)
      .set({ lifecycleKey: null, lifecycleVersion: null })
      .where(eq(applications.id, permit.id))
  }
  return await markComplete(
    handle.db,
    plumber,
    { applicationId: permit.id, completedDate: COMPLETED_ON },
    signal,
    at('2027-03-03'),
  )
}

describe('a plumbing inspector marking a plumbing application complete', () => {
  it('is accepted on a core application', async () => {
    expect(await complete(false)).toMatchObject({ ok: true })
  })

  it('is accepted on a pinned application too', async () => {
    expect(await complete(true)).toMatchObject({ ok: true })
  })
})
