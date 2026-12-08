import { afterEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema, type StatePack } from '@/features/packs/schema'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_VESTING_KEYS } from '@/test/packs/xx/vesting'
import { XX_LOWER_CLOCK_PACK, XX_LOWER_SCOPED_CLOCK_PACK } from '@/test/packs/xx/vestingModes'
import { postAction } from '@/test/panelForm'
import { setupVestingWorld, VESTING_TYPE } from '@/test/vestingWorld'

let handle: TestDb | null = null

async function worldWith(pack: StatePack) {
  handle = await makeTestDb()
  return { db: handle.db, ...(await setupVestingWorld(handle.db, pack)) }
}

afterEach(async () => {
  setActivePackForTest(null)
  await handle?.drop()
  handle = null
})

type World = Awaited<ReturnType<typeof worldWith>>

async function publishScoped(v: World, value: number, typeValue: number, effectiveOn: string) {
  const { publishAction } = await import('@/app/(staff)/staff/settings/actions')
  const key = XX_VESTING_KEYS.reviewDays
  const body = {
    ruleKey: key,
    adoptingAuthority: 'Select Board',
    adoptedOn: effectiveOn,
    value,
    byApplicationType: { [VESTING_TYPE]: typeValue },
  }
  const published = await postAction(
    v.db,
    v.world.admin,
    publishAction,
    { kind: 'town_rule_setting', key, body: JSON.stringify(body), effectiveOn },
    at(effectiveOn),
  )
  expect(published).toMatchObject({ ok: true })
}

async function retireReviewDays(v: World, day: string) {
  const { retireTownRuleAction } = await import('@/app/(staff)/staff/settings/actions')
  const retired = await postAction(
    v.db,
    v.world.admin,
    retireTownRuleAction,
    { kind: 'town_rule_setting', key: XX_VESTING_KEYS.reviewDays },
    at(day),
  )
  expect(retired).toMatchObject({ ok: true })
}

async function reviewLength(v: World, app: string): Promise<number | null | undefined> {
  const [clock] = await v.clocksOf(app, XX_VESTING_KEYS.review)
  return clock?.lengthValue
}

describe('a lower-of clock setting', () => {
  it('declares a valid scoped pack', () =>
    expect(PackManifestSchema.safeParse(XX_LOWER_SCOPED_CLOCK_PACK.manifest).success).toBe(true))

  it('compares the pack default when the town had no value on the vesting day', async () => {
    const v = await worldWith(XX_LOWER_CLOCK_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    await v.publishReviewDays(20, '2027-03-20', '2027-04-01')
    await v.complete(app, '2027-04-05')
    expect(await reviewLength(v, app)).toBe(20)
  })

  it('compares the pack default once the town retires its value', async () => {
    const v = await worldWith(XX_LOWER_CLOCK_PACK)
    await v.publishReviewDays(45, '2027-02-01', '2027-02-01')
    const app = await v.fileFirstPermit('2027-03-01')
    await retireReviewDays(v, '2027-03-20')
    await v.complete(app, '2027-04-05')
    expect(await reviewLength(v, app)).toBe(30)
  })

  it('compares the values for the application type, not the town-wide ones', async () => {
    const v = await worldWith(XX_LOWER_SCOPED_CLOCK_PACK)
    await publishScoped(v, 40, 20, '2027-02-01')
    const app = await v.fileFirstPermit('2027-03-01')
    await publishScoped(v, 30, 60, '2027-04-01')
    await v.complete(app, '2027-04-05')
    expect(await reviewLength(v, app)).toBe(20)
  })
})
