import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clockAdjustments, clocks } from '@/db/schema'
import { renewPermit } from '@/features/building/renewal'
import { ADJUSTMENT_KINDS } from '@/features/clocks/adjustmentKinds'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('renewPermit under a rule that allows no renewal', () => {
  it('refuses with not_renewable and moves nothing', async () => {
    const app = await makeApplication(handle.db, world, { state: 'issued', issuedOn: '2027-03-15' })
    await handle.db.transaction((tx) =>
      startClocksFor(tx, app.applicationId, 'permit_issued', d('2027-03-15'), signal),
    )
    const nh = packById('nh')
    setActivePackForTest({
      ...nh,
      manifest: {
        ...nh.manifest,
        rules: nh.manifest.rules.map((r) =>
          r.key === 'town.bp.expiration' && r.kind === 'clock'
            ? { ...r, allowedAdjustments: ADJUSTMENT_KINDS.filter((k) => k !== 'renewal') }
            : r,
        ),
      },
    })
    const result = await renewPermit(
      handle.db,
      world.staff,
      { applicationId: app.applicationId, renewedOn: d('2028-03-01') },
      signal,
    )
    expect(result).toEqual({ ok: false, error: 'not_renewable' })
    const rows = await handle.db.select().from(clocks).where(clocksOfApplication(app.applicationId))
    expect(rows.find((c) => c.ruleKey === 'town.bp.expiration')?.currentDue).toBe('2028-03-15')
    expect(await handle.db.select().from(clockAdjustments)).toHaveLength(0)
  })
})
