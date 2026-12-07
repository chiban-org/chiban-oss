import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { configVersions } from '@/db/schema'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { classifyChoice, electionProblem } from '@/features/vesting/electionChoices'
import { electionOptions } from '@/features/vesting/electionOptions'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupElectionWorld } from '@/test/electionWorld'
import { makeTestStore } from '@/test/objectStore'
import {
  XX_ELECTION_KEYS,
  XX_ELECTION_MOVES,
  XX_ELECTION_PACK,
  XX_ELECTION_RECOMPUTE_PACK,
} from '@/test/packs/xx/election'
import { XX_VESTING_KEYS } from '@/test/packs/xx/vesting'
import { postAction } from '@/test/panelForm'
import { VESTING_FEES } from '@/test/vestingWorld'
import type { CivilDate } from '@/types/civilDate'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const signal = new AbortController().signal
let handle: TestDb | null = null

async function worldWith(pack: StatePack) {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  return await setupElectionWorld(handle.db, pack)
}

async function publishOtherDays(v: Awaited<ReturnType<typeof worldWith>>, day: string) {
  const { publishAction } = await import('@/app/(staff)/staff/settings/actions')
  const key = XX_ELECTION_KEYS.otherDays
  const body = { ruleKey: key, adoptingAuthority: 'Select Board', adoptedOn: day, value: 20 }
  const published = await postAction(
    handle?.db as TestDb['db'],
    v.world.admin,
    publishAction,
    { kind: 'town_rule_setting', key, body: JSON.stringify(body), effectiveOn: day },
    at(day),
  )
  expect(published).toMatchObject({ ok: true })
  return await publishedIdOf(key)
}

async function publishPerAbutterSchedule(
  v: Awaited<ReturnType<typeof worldWith>>,
  day: string,
): Promise<string> {
  const { publishAction } = await import('@/app/(staff)/staff/settings/actions')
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
  const published = await postAction(
    handle?.db as TestDb['db'],
    v.world.admin,
    publishAction,
    { kind: 'fee_schedule', key: VESTING_FEES, body: JSON.stringify(body), effectiveOn: day },
    at(day),
  )
  expect(published).toMatchObject({ ok: true })
  return await publishedIdOf(VESTING_FEES)
}

async function publishedIdOf(key: string): Promise<string> {
  const [row] = await (handle?.db as TestDb['db'])
    .select({ id: configVersions.id })
    .from(configVersions)
    .where(and(eq(configVersions.key, key), eq(configVersions.status, 'published')))
  return row?.id ?? ''
}

afterEach(async () => {
  setActivePackForTest(null)
  await handle?.drop()
  handle = null
})

describe('election choices', () => {
  it('offers the vesting record and the versions in force before the decision', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    await v.decide(app, '2027-04-15')
    const v3 = await v.publishFeeSchedule({ effectiveOn: '2027-04-20', baseCents: 2000 })
    const db = handle?.db
    if (db === undefined) return
    const e = {
      db,
      ref: { kind: 'application' as const, id: app },
      on: '2027-04-25' as CivilDate,
      signal,
    }
    const options = await electionOptions(e, 'fee_schedule')
    const [record] = await v.vestingOf(app)
    expect(options.map((o) => o.value).sort()).toEqual([record?.id, v2].sort())
    expect(options.map((o) => o.value)).not.toContain(v3)
    for (const option of options) {
      const choice = await classifyChoice(e, 'fee_schedule', option.value)
      expect(await electionProblem(e, { settings: ['fee_schedule'], choices: [choice] })).toBeNull()
    }
  })

  it('lets staff record an election from the versions the panel form offers', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    const db = handle?.db
    if (db === undefined) return
    const panel = await loadCasePanel(
      db,
      { kind: 'application', id: app },
      v.world.staff,
      signal,
      at('2027-04-10'),
    )
    const field = panel?.moves
      .find((m) => m.transitionKey === XX_ELECTION_MOVES.elect)
      ?.fields.find((f) => f.key === 'choice_fee_schedule')
    const offered = (field?.options ?? []).map((o) => o.value)
    expect(offered).toContain(v2)
    const chosen = offered.find((value) => value === v2) ?? ''
    expect(await v.elect(app, '2027-04-10', { choice_fee_schedule: chosen })).toMatchObject({
      ok: true,
    })
    expect(await v.resolvedFeeSchedule(app, '2027-04-11')).toBe(v2)
  })

  it('offers and accepts only the clock settings the case type binds', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const bound = await v.publishClockSetting(60, '2027-04-01')
    const other = await publishOtherDays(v, '2027-04-01')
    const db = handle?.db
    if (db === undefined) return
    const e = {
      db,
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
  })

  it('resolves through an elected record that is not the earliest', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    await v.moveEmitting(app, XX_VESTING_KEYS.agreementRecorded, '2027-04-05')
    const agreement = (await v.vestingOf(app)).find(
      (r) => r.vestingKind === XX_VESTING_KEYS.agreement,
    )
    expect(await v.resolvedFeeSchedule(app, '2027-04-09')).toBe(v.v1)
    expect(
      await v.elect(app, '2027-04-10', { choice_fee_schedule: agreement?.id ?? '' }),
    ).toMatchObject({ ok: true })
    expect(await v.resolvedFeeSchedule(app, '2027-04-11')).toBe(v2)
  })

  it('ends an election with a later one', async () => {
    const v = await worldWith(XX_ELECTION_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    const days = await v.publishClockSetting(60, '2027-04-01')
    expect(await v.elect(app, '2027-04-10', { choice_fee_schedule: v2 })).toMatchObject({
      ok: true,
    })
    expect(await v.elect(app, '2027-04-12', { choice_clock_setting: days })).toMatchObject({
      ok: true,
    })
    expect(await v.resolvedFeeSchedule(app, '2027-04-11')).toBe(v2)
    expect(await v.resolvedFeeSchedule(app, '2027-04-13')).toBe(v.v1)
  })

  it('refuses an election whose recomputed fee cannot be priced yet', async () => {
    const v = await worldWith(XX_ELECTION_RECOMPUTE_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    await v.assess(app, 'at_approval', '2027-03-05')
    const byAbutter = await publishPerAbutterSchedule(v, '2027-04-01')
    const elected = await v.elect(app, '2027-04-10', { choice_fee_schedule: byAbutter })
    expect(elected).toMatchObject({
      ok: false,
      error:
        'The fee under that version cannot be worked out yet. Issue the abutter list or enter what the fee needs first.',
    })
    expect(await v.assessmentTotals(app)).toEqual({ at_approval: 5000 })
    expect(await v.resolvedFeeSchedule(app, '2027-04-11')).toBe(v.v1)
  })

  it('keeps a paid assessment and recomputes the unpaid one', async () => {
    const v = await worldWith(XX_ELECTION_RECOMPUTE_PACK)
    const app = await v.fileFirstPermit('2027-03-01')
    await v.assess(app, 'at_intake', '2027-03-02')
    await v.payIntake(app, '2027-03-02')
    await v.assess(app, 'at_approval', '2027-03-05')
    const v2 = await v.publishFeeSchedule({ effectiveOn: '2027-04-01', baseCents: 3000 })
    expect(await v.elect(app, '2027-04-10', { choice_fee_schedule: v2 })).toMatchObject({
      ok: true,
    })
    expect(await v.assessmentTotals(app)).toEqual({ at_intake: 5000, at_approval: 3000 })
  })
})
