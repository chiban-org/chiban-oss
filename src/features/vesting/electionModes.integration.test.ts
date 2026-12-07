import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { configVersions } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { electionOptions } from '@/features/vesting/electionOptions'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupElectionWorld } from '@/test/electionWorld'
import { makeTestStore } from '@/test/objectStore'
import { XX_ELECTION_KEYS } from '@/test/packs/xx/election'
import { XX_ELECTION_MODES_PACK, XX_OTHER_REVIEW_RULE } from '@/test/packs/xx/electionModes'
import { XX_MODE_KEYS, XX_MODE_MOVES } from '@/test/packs/xx/vestingModes'
import { postAction } from '@/test/panelForm'
import { DEVELOPMENT_FEES } from '@/test/vestingModesWorld'
import { VESTING_FEES } from '@/test/vestingWorld'
import type { CivilDate } from '@/types/civilDate'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const signal = new AbortController().signal
const INCOMPLETE =
  'The fee under that version cannot be worked out yet. Issue the abutter list or enter what the fee needs first.'
let handle: TestDb | null = null

function db(): TestDb['db'] {
  if (handle === null) throw new TypeError('no test database')
  return handle.db
}

async function world() {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  return await setupElectionWorld(handle.db, XX_ELECTION_MODES_PACK)
}

type World = Awaited<ReturnType<typeof world>>

async function publishedIdOf(key: string): Promise<string> {
  const [row] = await db()
    .select({ id: configVersions.id })
    .from(configVersions)
    .where(and(eq(configVersions.key, key), eq(configVersions.status, 'published')))
  return row?.id ?? ''
}

async function publish(
  v: World,
  setting: { kind: string; key: string; body: unknown },
  day: string,
) {
  const { kind, key, body } = setting
  const { publishAction } = await import('@/app/(staff)/staff/settings/actions')
  const published = await postAction(
    db(),
    v.world.admin,
    publishAction,
    { kind, key, body: JSON.stringify(body), effectiveOn: day },
    at(day),
  )
  expect(published).toMatchObject({ ok: true })
  return await publishedIdOf(key)
}

async function publishPerAbutterSchedule(v: World, day: string): Promise<string> {
  const perAbutter = {
    op: 'per_unit',
    source: { kind: 'count_of', what: 'abutters_on_issued_list' },
    centsPerUnit: 1000,
  }
  const body = {
    key: VESTING_FEES,
    lines: [
      { code: 'base', label: 'Base fee', due: 'at_intake', expr: { op: 'flat', cents: 5000 } },
      { code: 'approval', label: 'Approval fee', due: 'at_approval', expr: perAbutter },
    ],
  }
  return await publish(v, { kind: 'fee_schedule', key: VESTING_FEES, body }, day)
}

async function publishOtherReviewType(v: World): Promise<void> {
  const classification = XX_ELECTION_MODES_PACK.manifest.classifications.find(
    (c) => c.key === 'xx.building_permit',
  )
  await saveAndPublish(
    db(),
    v.world.admin,
    'application_type',
    'XO',
    appTypeBody({
      key: 'XO',
      prefix: 'XO',
      classification: 'xx.building_permit',
      bindings: [...(classification?.mandatoryRuleKeys ?? []), XX_OTHER_REVIEW_RULE],
      workflow: { substeps: [], closesOn: 'issuance', reviewRequired: false },
    }),
  )
}

afterEach(async () => {
  setActivePackForTest(null)
  await handle?.drop()
  handle = null
})

describe('elections on vesting modes', () => {
  it('declares a valid pack', () => {
    expect(
      PackManifestSchema.safeParse(XX_ELECTION_MODES_PACK.manifest).error?.issues,
    ).toBeUndefined()
  })

  it('uses the elected version over the vested-quantity split of the development record', async () => {
    const v = await world()
    const app = await v.fileDevelopment(10, '2027-03-01')
    const v2 = await v.publishFees(
      DEVELOPMENT_FEES,
      [{ code: 'units', perUnitCents: 1500 }],
      '2027-03-20',
      '2027-04-01',
    )
    await v.amendUnits(app, 12, '2027-05-03')
    expect(await v.assess(app, 'at_approval', '2027-05-04')).toBe(13000)
    expect(await v.elect(app, '2027-05-05', { choice_fee_schedule: v2 })).toMatchObject({
      ok: true,
    })
    expect(await v.assess(app, 'at_approval', '2027-05-06')).toBe(18000)
  })

  it('refuses electing a lower-of record whose current schedule cannot price the recomputed fee', async () => {
    const v = await world()
    const app = await v.fileFirstPermit('2027-03-01')
    await v.staffMove(app, XX_MODE_MOVES.approveTentativeMap, '2027-03-05')
    expect(await v.assess(app, 'at_approval', '2027-03-06')).toBe(5000)
    await publishPerAbutterSchedule(v, '2027-04-01')
    const record = (await v.vestingOf(app)).find((r) => r.vestingKind === XX_MODE_KEYS.tentativeMap)
    const elected = await v.elect(app, '2027-04-10', { choice_fee_schedule: record?.id ?? '' })
    expect(elected).toMatchObject({ ok: false, error: INCOMPLETE })
    expect(await v.assessmentTotals(app)).toEqual({ at_approval: 5000 })
  })

  it('neither offers nor accepts a clock setting bound only to another application type', async () => {
    const v = await world()
    await publishOtherReviewType(v)
    const app = await v.fileFirstPermit('2027-03-01')
    const bound = await v.publishClockSetting(60, '2027-04-01')
    const otherDays = {
      ruleKey: XX_ELECTION_KEYS.otherDays,
      adoptingAuthority: 'Select Board',
      adoptedOn: '2027-04-01',
      value: 20,
    }
    const other = await publish(
      v,
      { kind: 'town_rule_setting', key: XX_ELECTION_KEYS.otherDays, body: otherDays },
      '2027-04-01',
    )
    const e = {
      db: db(),
      ref: { kind: 'application' as const, id: app },
      on: '2027-04-10' as CivilDate,
      signal,
    }
    const offered = (await electionOptions(e, 'clock_setting')).map((o) => o.value)
    expect(offered).toContain(bound)
    expect(offered).not.toContain(other)
    expect(await v.elect(app, '2027-04-10', { choice_clock_setting: other })).toMatchObject({
      ok: false,
    })
    expect(await v.elect(app, '2027-04-10', { choice_clock_setting: bound })).toMatchObject({
      ok: true,
    })
  })
})
