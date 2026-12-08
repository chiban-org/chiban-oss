import { and, desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, caseTransitions, clocks, configVersions } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import { getPublishedAsOf } from '@/features/config/store'
import { assessFees } from '@/features/fees/assess'
import type { FeeStage } from '@/features/fees/feeSchema'
import { optionSnapshotOf } from '@/features/localOptions/snapshot'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_APPEAL_PERIOD_KEY,
  XX_APPEAL_PERIOD_SETTING_KEY,
  XX_TOWN_SET_APPEAL_WINDOW,
} from '@/test/packs/xx/settingVariants'
import { postAction, submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const TYPE = 'XC'
const FEES = 'xx-flat-fees'
let handle: TestDb
let world: AppLifecycleWorld

const d = (day: string) => day as CivilDate

async function publishThroughForm(
  entries: Record<string, string>,
  day: string,
  effectiveOn?: string,
) {
  const { publishAction } = await import('@/app/(staff)/staff/settings/actions')
  return await postAction(
    handle.db,
    world.admin,
    publishAction,
    effectiveOn === undefined ? entries : { ...entries, effectiveOn },
    at(day),
  )
}

async function publishFeeSchedule(baseCents: number, day: string, effectiveOn?: string) {
  const body = {
    key: FEES,
    lines: [
      {
        code: 'base',
        label: 'Base fee',
        due: 'at_approval',
        expr: { op: 'flat', cents: baseCents },
      },
    ],
  }
  const published = await publishThroughForm(
    { kind: 'fee_schedule', key: FEES, body: JSON.stringify(body) },
    day,
    effectiveOn,
  )
  expect(published).toMatchObject({ ok: true })
}

async function publishTownSetting(value: number, day: string, effectiveOn?: string) {
  const body = {
    ruleKey: XX_APPEAL_PERIOD_SETTING_KEY,
    adoptingAuthority: 'Select Board',
    adoptedOn: day,
    value,
  }
  const published = await publishThroughForm(
    { kind: 'town_rule_setting', key: XX_APPEAL_PERIOD_SETTING_KEY, body: JSON.stringify(body) },
    day,
    effectiveOn,
  )
  expect(published).toMatchObject({ ok: true })
}

async function setLocalCode(code: string, day: string) {
  const body = { key: 'default', values: { 'xx.permits_issued': true, 'xx.code': code }, facts: {} }
  const published = await publishThroughForm(
    { kind: 'local_options', key: 'default', body: JSON.stringify(body) },
    day,
  )
  expect(published).toMatchObject({ ok: true })
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_TOWN_SET_APPEAL_WINDOW)
  await publishFeeSchedule(5000, '2027-03-01')
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE,
    appTypeBody({
      key: TYPE,
      prefix: TYPE,
      classification: 'xx.trade_permit',
      feeScheduleKey: FEES,
      bindings: [XX_APPEAL_PERIOD_KEY],
      workflow: {
        substeps: [],
        closesOn: 'certificate_of_occupancy',
        switches: { 'xx.direct_issue': true },
      },
    }),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function filedApp(): Promise<string> {
  const made = await makeApplication(handle.db, world, {}, at('2027-04-01'), TYPE)
  await fileApplication(handle.db, world, made.applicationId, '2027-04-05')
  return made.applicationId
}

async function assessedTotal(applicationId: string, stage: FeeStage): Promise<number> {
  const assessed = await handle.db.transaction((tx) =>
    assessFees(tx, applicationId, stage, world.staff, signal),
  )
  if (!assessed.ok) return -1
  return assessed.value.totalCents
}

async function clockOf(applicationId: string, ruleKey: string) {
  const [row] = await handle.db
    .select()
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, ruleKey)))
  return row
}

async function configPinsOf(applicationId: string): Promise<unknown> {
  const [row] = await handle.db
    .select({ pins: applications.configPins })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row?.pins
}

async function lastMoveOf(applicationId: string) {
  const [row] = await handle.db
    .select()
    .from(caseTransitions)
    .where(eq(caseTransitions.caseId, applicationId))
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  return row
}

async function effectiveOnOf(kind: string, key: string, version: number) {
  const [row] = await handle.db
    .select({ effectiveOn: configVersions.effectiveOn })
    .from(configVersions)
    .where(
      and(
        eq(configVersions.kind, kind),
        eq(configVersions.key, key),
        eq(configVersions.version, version),
      ),
    )
  return row?.effectiveOn
}

describe('the declared resolution of each setting kind, without vesting', () => {
  it('assesses from the fee schedule pinned at creation after a later one is published', async () => {
    const app = await filedApp()
    await publishFeeSchedule(9000, '2027-04-06', '2027-04-10')
    expect(await assessedTotal(app, 'at_approval')).toBe(5000)
  })

  it('reads an unscoped clock setting published after creation for a clock started later', async () => {
    const app = await filedApp()
    await publishTownSetting(45, '2027-04-10', '2027-04-10')
    await handle.db.transaction((tx) =>
      startClocksFor(tx, app, 'board_vote', d('2027-04-12'), signal),
    )
    expect(await clockOf(app, XX_APPEAL_PERIOD_KEY)).toMatchObject({ lengthValue: 45 })
  })

  it('keeps the local options captured at submission', async () => {
    const app = await filedApp()
    await setLocalCode('xx.code.b', '2027-04-06')
    const context = await loadApplicationContext(handle.db, app, signal)
    expect(context === null ? null : optionSnapshotOf(context)['xx.code']).toBe('xx.code.a')
  })

  it('records the case pins as the setting versions of a move, as today', async () => {
    const app = await filedApp()
    const issued = await submitPanelForm(
      handle.db,
      world.staff,
      { kind: 'application', id: app },
      'issue_at_counter',
      { acted_on: '2027-04-20' },
      at('2027-04-20'),
    )
    expect(issued).toMatchObject({ ok: true })
    expect((await lastMoveOf(app))?.settingVersions).toEqual(await configPinsOf(app))
  })
})

describe('the effective date of a published version', () => {
  it('finds the version in force on a date by its effective date', async () => {
    await publishFeeSchedule(9000, '2027-04-02', '2027-05-01')
    expect(
      (await getPublishedAsOf(handle.db, 'fee_schedule', FEES, d('2027-04-30'), signal))?.version,
    ).toBe(1)
    expect(
      (await getPublishedAsOf(handle.db, 'fee_schedule', FEES, d('2027-05-01'), signal))?.version,
    ).toBe(2)
  })

  it("dates a version published without an effective date by the town's today", async () => {
    expect(await effectiveOnOf('fee_schedule', FEES, 1)).toBe('2027-03-01')
  })

  it('records the effective date given on the publish form', async () => {
    await publishFeeSchedule(9000, '2027-04-02', '2027-01-15')
    expect(await effectiveOnOf('fee_schedule', FEES, 2)).toBe('2027-01-15')
  })

  it("dates a rolled back version by the town's today", async () => {
    await publishFeeSchedule(9000, '2027-04-02', '2027-05-01')
    const { rollbackAction } = await import('@/app/(staff)/staff/settings/actions')
    const rolled = await postAction(
      handle.db,
      world.admin,
      rollbackAction,
      { kind: 'fee_schedule', key: FEES, toVersion: '1' },
      at('2027-04-08'),
    )
    expect(rolled).toMatchObject({ ok: true })
    expect(await effectiveOnOf('fee_schedule', FEES, 3)).toBe('2027-04-08')
  })

  it('prefers the higher version when two take effect on the same day', async () => {
    await publishFeeSchedule(9000, '2027-04-02', '2027-05-01')
    await publishFeeSchedule(7000, '2027-04-03', '2027-05-01')
    expect(
      (await getPublishedAsOf(handle.db, 'fee_schedule', FEES, d('2027-05-01'), signal))?.version,
    ).toBe(3)
  })
})
