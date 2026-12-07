import { afterEach, describe, expect, it, vi } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema, type StatePack } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupElectionWorld } from '@/test/electionWorld'
import { makeTestStore } from '@/test/objectStore'
import {
  XX_ELECTION_LOWER_PACK,
  XX_ELECTION_NO_OPT_IN_PACK,
  XX_ELECTION_PACK,
  XX_ELECTION_RECOMPUTE_PACK,
} from '@/test/packs/xx/election'
import { XX_VESTING_KEYS } from '@/test/packs/xx/vesting'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

let handle: TestDb | null = null

async function worldWith(pack: StatePack) {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  return await setupElectionWorld(handle.db, pack)
}

afterEach(async () => {
  setActivePackForTest(null)
  await handle?.drop()
  handle = null
})

describe('elect_version', () => {
  it('declares valid packs', () => {
    expect(PackManifestSchema.safeParse(XX_ELECTION_PACK.manifest).error?.issues).toBeUndefined()
    expect(
      PackManifestSchema.safeParse(XX_ELECTION_RECOMPUTE_PACK.manifest).error?.issues,
    ).toBeUndefined()
    expect(
      PackManifestSchema.safeParse(XX_ELECTION_NO_OPT_IN_PACK.manifest).error?.issues,
    ).toBeUndefined()
  })

  it('uses the elected version over the lower-of mode of the vesting record', async () => {
    const v = await worldWith(XX_ELECTION_LOWER_PACK)
    expect(PackManifestSchema.safeParse(XX_ELECTION_LOWER_PACK.manifest).success).toBe(true)
    const app = await v.fileFirstPermit('2027-03-01')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 8000 })
    expect(await v.assess(app, 'at_approval', '2027-04-05')).toBe(5000)
    expect(await v.elect(app, '2027-04-10', { choice_fee_schedule: v2 })).toMatchObject({
      ok: true,
    })
    expect(await v.assess(app, 'at_approval', '2027-04-20')).toBe(8000)
  })

  it('applies an election to assessments made after it and keeps the one before', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    await v.assess(app, 'at_intake', '2027-03-05')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    expect(await v.elect(app, '2027-04-10', { choice_fee_schedule: v2 })).toMatchObject({
      ok: true,
    })
    await v.assess(app, 'at_approval', '2027-04-20')
    expect(await v.assessmentTotals(app)).toEqual({ at_intake: 5000, at_approval: 3000 })
  })

  it('records the elected schedule as the setting version of a later move', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    expect(await v.elect(app, '2027-04-10', { choice_fee_schedule: v2 })).toMatchObject({
      ok: true,
    })
    await v.complete(app, '2027-04-12')
    expect((await v.lastMoveOf(app))?.settingVersions).toMatchObject({ feeSchedule: v2 })
  })

  it("keeps a running clock's length after an election", async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    await v.startDecisionClock(app, '2027-03-05')
    const later = await v.publishClockSetting(60, '2027-04-01')
    expect(await v.elect(app, '2027-04-10', { choice_clock_setting: later })).toMatchObject({
      ok: true,
    })
    expect(await v.reviewClockOf(app)).toMatchObject({ lengthValue: 30 })
  })

  it('starts a clock after the election on the elected setting', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const later = await v.publishClockSetting(60, '2027-04-01')
    expect(await v.elect(app, '2027-04-10', { choice_clock_setting: later })).toMatchObject({
      ok: true,
    })
    await v.startDecisionClock(app, '2027-04-12')
    expect(await v.reviewClockOf(app)).toMatchObject({ lengthValue: 60 })
  })

  it('refuses a version adopted after the decision', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const before = await v.publishFeeSchedule({ effectiveOn: '2027-04-10', baseCents: 4000 })
    await v.decide(app, '2027-04-15')
    const after = await v.publishFeeSchedule({ effectiveOn: '2027-04-20', baseCents: 3000 })
    expect(await v.elect(app, '2027-04-25', { choice_fee_schedule: after })).toMatchObject({
      ok: false,
    })
    expect(await v.elect(app, '2027-04-25', { choice_fee_schedule: before })).toMatchObject({
      ok: true,
    })
  })

  it('drops the election when the application is amended, from the amendment on', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    expect(await v.elect(app, '2027-04-10', { choice_fee_schedule: v2 })).toMatchObject({
      ok: true,
    })
    await v.amend(app, '2027-04-12')
    expect(await v.resolvedFeeSchedule(app, '2027-04-11')).toBe(v2)
    expect(await v.resolvedFeeSchedule(app, '2027-04-13')).toBe(v.v1)
  })

  it('recomputes the unpaid assessment when the pack says so', async () => {
    const v = await worldWith(XX_ELECTION_RECOMPUTE_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    await v.assess(app, 'at_intake', '2027-03-05')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    expect(await v.elect(app, '2027-04-10', { choice_fee_schedule: v2 })).toMatchObject({
      ok: true,
    })
    expect(await v.assessmentTotals(app)).toEqual({ at_intake: 3000 })
  })

  it('refuses a later version the vesting kind does not opt into and accepts its own record', async () => {
    const v = await worldWith(XX_ELECTION_NO_OPT_IN_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    expect(await v.elect(app, '2027-04-10', { choice_fee_schedule: v2 })).toMatchObject({
      ok: false,
    })
    const [record] = await v.vestingOf(app)
    expect(
      await v.elect(app, '2027-04-10', { choice_fee_schedule: record?.id ?? '' }),
    ).toMatchObject({ ok: true })
    expect(await v.resolvedFeeSchedule(app, '2027-04-11')).toBe(v.v1)
  })

  it('refuses an election once nothing vests the setting', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    await v.moveEmitting(app, XX_VESTING_KEYS.dormant, '2027-04-05')
    expect(await v.elect(app, '2027-04-10', { choice_fee_schedule: v2 })).toMatchObject({
      ok: false,
    })
  })

  it('drops the election on an amendment recorded later the same day', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    expect(await v.elect(app, '2027-04-10', { choice_fee_schedule: v2 })).toMatchObject({
      ok: true,
    })
    await v.amend(app, '2027-04-10')
    expect(await v.resolvedFeeSchedule(app, '2027-04-11')).toBe(v.v1)
  })

  it('keeps an election recorded after an amendment the same day', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    await v.amend(app, '2027-04-10')
    expect(await v.elect(app, '2027-04-10', { choice_fee_schedule: v2 })).toMatchObject({
      ok: true,
    })
    expect(await v.resolvedFeeSchedule(app, '2027-04-11')).toBe(v2)
    expect((await v.lastMoveOf(app))?.decidedBy).toEqual({ kind: 'reserved', actor: 'applicant' })
  })
})
