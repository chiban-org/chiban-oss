import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { assessFees } from '@/features/fees/assess'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { type LifecycleWorld, move, openSiteReview, sweep } from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import { XX_FEE_BAR_KEY, xxFeesBarredPack } from '@/test/packs/xx/vocabulary/refunds'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function barLiftedInVersionTwo(): StatePack {
  const pack = xxFeesBarredPack()
  const rules = pack.manifest.rules.flatMap((r) =>
    r.key === XX_FEE_BAR_KEY && r.kind === 'clock'
      ? [
          r,
          {
            ...r,
            version: 2,
            consequence: { kind: 'none_stated' as const, text: 'The act states no consequence.' },
          },
        ]
      : [r],
  )
  return { ...pack, manifest: { ...pack.manifest, rules } }
}

describe('a fee bar declared on one version of a clock', () => {
  it('does not bar fees on a clock that runs under a version without it', async () => {
    world = await setupExtensionWorld(handle.db, barLiftedInVersionTwo())
    ref = await openSiteReview(handle.db, world, '2027-01-04')
    expect(await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')).toMatchObject({
      ok: true,
    })
    await sweep(handle.db, '2027-02-16')
    const [bar] = await handle.db.select().from(clocks).where(eq(clocks.ruleKey, XX_FEE_BAR_KEY))
    expect([bar?.ruleVersion, bar?.status]).toEqual([2, 'overdue'])
    const assessed = await handle.db.transaction((tx) =>
      assessFees(
        tx,
        ref.id,
        'at_approval',
        world.staff,
        signal,
        undefined,
        '2027-02-16' as CivilDate,
      ),
    )
    expect(assessed).toMatchObject({ ok: true })
  })
})
