import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, feeAssessments } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema } from '@/features/packs/schema'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_VESTING_KEYS as K, XX_VESTING_PACK } from '@/test/packs/xx/vesting'
import { setupVestingWorld, VESTING_FEES } from '@/test/vestingWorld'

const AT_INTAKE = 'XI'

let handle: TestDb
let v: Awaited<ReturnType<typeof setupVestingWorld>>

beforeEach(async () => {
  handle = await makeTestDb()
  v = await setupVestingWorld(handle.db, XX_VESTING_PACK)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('vesting records', () => {
  it('declares a valid pack', () =>
    expect(PackManifestSchema.safeParse(XX_VESTING_PACK.manifest).success).toBe(true))

  it('fixes the series record on receipt of the first permit and resolves its fee schedule as of that day', async () => {
    const first = await v.fileFirstPermit('2027-03-01')
    await v.publishFeeSchedule(9000, '2027-03-20', '2027-04-01')
    const second = await v.fileLaterPermit('2027-05-03', { seriesOf: first })
    expect(await v.vestingOf(second)).toEqual([
      expect.objectContaining({
        vestingKind: K.series,
        fixedOn: '2027-03-01',
        sourceLinkId: expect.any(String),
      }),
    ])
    expect(await v.assessedTotal(second, 'at_intake', '2027-05-03')).toBe(5000)
  })

  it('ends the record on the dormancy event', async () => {
    const first = await v.fileFirstPermit('2027-03-01')
    await v.moveEmitting(first, K.dormant, '2027-06-01')
    expect(await v.vestingOf(first)).toEqual([
      expect.objectContaining({ endedOn: '2027-06-01', endedReason: K.dormant }),
    ])
  })

  it('ends the copies the series record made on later permits', async () => {
    const first = await v.fileFirstPermit('2027-03-01')
    const second = await v.fileLaterPermit('2027-05-03', { seriesOf: first })
    await v.moveEmitting(first, K.dormant, '2027-06-01')
    expect(await v.vestingOf(second)).toEqual([
      expect.objectContaining({
        vestingKind: K.series,
        endedOn: '2027-06-01',
        endedReason: K.dormant,
      }),
    ])
  })

  it('leaves the first permit vested when a later permit goes dormant', async () => {
    const first = await v.fileFirstPermit('2027-03-01')
    const second = await v.fileLaterPermit('2027-05-03', { seriesOf: first })
    await v.moveEmitting(second, K.dormant, '2027-06-01')
    expect(await v.vestingOf(first)).toEqual([
      expect.objectContaining({ vestingKind: K.series, endedOn: null }),
    ])
    expect(await v.vestingOf(second)).toEqual([
      expect.objectContaining({ vestingKind: K.series, endedOn: '2027-06-01' }),
    ])
  })

  it('holds two kinds at once, each for its own settings', async () => {
    const app = await v.fileFirstPermit('2027-03-01')
    await v.moveEmitting(app, K.planApproved, '2027-03-20')
    expect((await v.vestingOf(app)).map((r) => r.vestingKind).sort()).toEqual([
      K.series,
      K.siteSpecific,
    ])
    expect((await v.vestingOf(app)).find((r) => r.vestingKind === K.siteSpecific)).toMatchObject({
      termEndsOn: '2030-03-20',
    })
  })

  it('fixes a record on the other case of a link when the event is written there', async () => {
    const first = await v.fileFirstPermit('2027-03-01')
    const second = await v.fileLaterPermit('2027-03-10', { seriesOf: first })
    await v.moveEmitting(first, K.planApproved, '2027-03-20')
    expect((await v.vestingOf(second)).map((r) => [r.vestingKind, r.fixedOn]).sort()).toEqual([
      [K.masterPlan, '2027-03-20'],
      [K.series, '2027-03-01'],
    ])
  })

  it('reads a vested clock setting as of the fixed date, the pack default when the town had none', async () => {
    const app = await v.fileFirstPermit('2027-03-01')
    await v.publishReviewDays(45, '2027-03-20', '2027-04-01')
    await v.complete(app, '2027-04-05')
    expect(await v.clocksOf(app, K.review)).toEqual([expect.objectContaining({ lengthValue: 30 })])
  })

  it('carries a development agreement to a later case on the same parcel', async () => {
    const agreement = await v.fileFirstPermit('2027-02-01')
    await v.moveEmitting(agreement, K.agreementRecorded, '2027-02-01')
    const later = await v.fileFirstPermit('2027-05-03')
    expect(await v.linksTo(later)).toContainEqual(
      expect.objectContaining({ linkKind: K.runsWithLand, fromId: agreement }),
    )
    expect((await v.vestingOf(later)).map((r) => r.vestingKind).sort()).toEqual([
      K.agreement,
      K.series,
    ])
  })

  it('prices the intake fee of a later permit on the land at the carried agreement', async () => {
    const classification = XX_VESTING_PACK.manifest.classifications.find(
      (c) => c.key === 'xx.building_permit',
    )
    await saveAndPublish(
      handle.db,
      v.world.admin,
      'application_type',
      AT_INTAKE,
      appTypeBody({
        key: AT_INTAKE,
        prefix: AT_INTAKE,
        classification: 'xx.building_permit',
        feeScheduleKey: VESTING_FEES,
        payTiming: 'at_intake',
        bindings: classification?.mandatoryRuleKeys ?? [],
      }),
    )
    const agreement = await v.fileFirstPermit('2027-02-01')
    await v.moveEmitting(agreement, K.agreementRecorded, '2027-02-01')
    await v.publishFeeSchedule(9000, '2027-03-20', '2027-04-01')
    const made = await makeApplication(handle.db, v.world, {}, at('2027-05-03'), AT_INTAKE)
    await fileApplication(handle.db, v.world, made.applicationId, '2027-05-03')
    const assessed = await handle.db
      .select({ totalCents: feeAssessments.totalCents })
      .from(feeAssessments)
      .where(eq(feeAssessments.applicationId, made.applicationId))
    expect(assessed).toEqual([{ totalCents: 5000 }])
  })

  it('keeps a building permit from lapsing while the site-specific right stands', async () => {
    const app = await v.fileFirstPermit('2027-03-01')
    await v.moveEmitting(app, K.planApproved, '2027-03-20')
    await v.issue(app, '2027-04-01')
    expect(await v.clocksOf(app, K.lapse)).toEqual([])
  })

  it('starts the lapse clock on a permit with no site-specific right', async () => {
    const app = await v.fileFirstPermit('2027-03-01')
    await v.issue(app, '2027-04-01')
    expect(await v.clocksOf(app, K.lapse)).toHaveLength(1)
  })

  it('records the vested fee schedule as the setting version of a later move', async () => {
    const first = await v.fileFirstPermit('2027-03-01')
    const v2 = await v.publishFeeSchedule(9000, '2027-03-20', '2027-04-01')
    const second = await v.fileLaterPermit('2027-05-03', { seriesOf: first })
    const decided = await v.decide(second, '2027-05-20')
    const [pinned] = await handle.db
      .select({ pins: applications.configPins })
      .from(applications)
      .where(eq(applications.id, first))
    const v1 = (pinned?.pins as { feeSchedule: string } | undefined)?.feeSchedule
    expect(v1).toEqual(expect.any(String))
    expect(v1).not.toBe(v2)
    expect(decided?.settingVersions).toMatchObject({ feeSchedule: v1 })
  })
})
