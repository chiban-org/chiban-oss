import { afterEach, describe, expect, it, vi } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema, type StatePack } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_VESTING_KEYS } from '@/test/packs/xx/vesting'
import {
  XX_LOWER_CLOCK_PACK,
  XX_MODE_MOVES,
  XX_MODES_PACK,
  XX_TEXAS_PACK,
} from '@/test/packs/xx/vestingModes'
import { DEVELOPMENT_FEES, setupVestingModesWorld } from '@/test/vestingModesWorld'
import { VESTING_FEES } from '@/test/vestingWorld'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

let handle: TestDb | null = null

async function worldWith(pack: StatePack) {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  return await setupVestingModesWorld(handle.db, pack)
}

afterEach(async () => {
  setActivePackForTest(null)
  await handle?.drop()
  handle = null
})

describe('vesting modes', () => {
  it('declares valid packs', () => {
    expect(PackManifestSchema.safeParse(XX_MODES_PACK.manifest).success).toBe(true)
    expect(PackManifestSchema.safeParse(XX_TEXAS_PACK.manifest).success).toBe(true)
    expect(PackManifestSchema.safeParse(XX_LOWER_CLOCK_PACK.manifest).success).toBe(true)
  })

  it('starts a clock on the lower of the vested and current town settings', async () => {
    const v = await worldWith(XX_LOWER_CLOCK_PACK)
    await v.publishReviewDays(45, '2027-02-01', '2027-02-01')
    const app = await v.fileFirstPermit('2027-03-01')
    await v.publishReviewDays(20, '2027-03-20', '2027-04-01')
    await v.complete(app, '2027-04-05')
    expect(await v.clocksOf(app, XX_VESTING_KEYS.review)).toEqual([
      expect.objectContaining({ lengthValue: 20 }),
    ])
  })

  it('never vests fees on the Texas variant', async () => {
    const v = await worldWith(XX_TEXAS_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    await v.publishFeeSchedule(9000, '2027-03-20', '2027-04-01')
    const later = await v.fileLaterPermit('2027-05-03', { seriesOf: app })
    expect(await v.assessedTotal(later, 'at_intake', '2027-05-03')).toBe(9000)
  })

  it('prices twelve units with ten vested', async () => {
    const v = await worldWith(XX_MODES_PACK)
    const app = await v.fileDevelopment(10, '2027-03-01')
    await v.publishFees(
      DEVELOPMENT_FEES,
      [{ code: 'units', perUnitCents: 1500 }],
      '2027-03-20',
      '2027-04-01',
    )
    await v.amendUnits(app, 12, '2027-05-03')
    expect(await v.assessedTotal(app, 'at_approval', '2027-05-03')).toBe(13000)
  })

  it('takes the lower amount of each fee line under a tentative map', async () => {
    const v = await worldWith(XX_MODES_PACK)
    await v.publishFees(
      VESTING_FEES,
      [
        { code: 'base', cents: 5000 },
        { code: 'review', cents: 2000 },
      ],
      '2027-02-01',
      '2027-02-01',
    )
    const app = await v.fileFirstPermit('2027-03-01')
    await v.staffMove(app, XX_MODE_MOVES.approveTentativeMap, '2027-03-05')
    await v.publishFees(
      VESTING_FEES,
      [
        { code: 'base', cents: 4000 },
        { code: 'review', cents: 3000 },
        { code: 'tech', cents: 500 },
      ],
      '2027-03-20',
      '2027-04-01',
    )
    expect(await v.assessedTotal(app, 'at_intake', '2027-05-03')).toBe(6500)
  })

  it('keeps the vested schedule through its window and the current one after', async () => {
    const v = await worldWith(XX_MODES_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    await v.staffMove(app, XX_MODE_MOVES.lockFees, '2027-03-01')
    await v.publishFeeSchedule(9000, '2027-03-20', '2027-04-01')
    expect(await v.assessedTotal(app, 'at_intake', '2029-01-05')).toBe(5000)
    expect(await v.assessedTotal(app, 'at_intake', '2029-01-06')).toBe(9000)
  })
})
