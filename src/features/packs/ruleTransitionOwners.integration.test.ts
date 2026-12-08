import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks, townCases } from '@/db/schema'
import { loadPack } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  applyRuleTransition,
  previewRuleTransition,
  type RuleTransition,
} from '@/features/packs/ruleTransitions'
import type { ClockRule, StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_SMOKE_WINDOW_KEY,
  XX_TOWN_SMOKE_KEY,
  XX_TOWN_SMOKE_PACK,
} from '@/test/packs/xx/townSmoke'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const SYSTEM = { kind: 'system' as const, job: 'rules:migrate' }
const window = XX_TOWN_SMOKE_PACK.manifest.rules.find((r) => r.key === XX_SMOKE_WINDOW_KEY)
if (window?.kind !== 'clock') throw new Error('no smoke window')
const SHORTER: ClockRule = { ...window, version: 2, length: { unit: 'days', value: 20 } }
const PACK: StatePack = {
  ...XX_TOWN_SMOKE_PACK,
  manifest: {
    ...XX_TOWN_SMOKE_PACK.manifest,
    rules: [...XX_TOWN_SMOKE_PACK.manifest.rules, SHORTER],
  },
}
const SWITCH: RuleTransition = {
  id: 't-town',
  ruleKey: XX_SMOKE_WINDOW_KEY,
  fromVersion: 1,
  toVersion: 2,
  policy: 'switch',
  reason: 'Comment window shortened',
}
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, PACK)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function townClock(): Promise<{ caseId: string; clockId: string }> {
  const [town] = await handle.db
    .insert(townCases)
    .values({
      number: `TC-2027-${randomUUID().slice(0, 4)}`,
      subject: 'Curative amendment petition',
      filedOn: '2027-04-01',
      lifecycleKey: XX_TOWN_SMOKE_KEY,
      lifecycleVersion: 1,
      state: 'noticed',
      stateCategory: 'open',
      createdBy: world.staff.userId,
    })
    .returning({ id: townCases.id })
  const caseId = town?.id ?? ''
  const [clock] = await handle.db
    .insert(clocks)
    .values({
      caseKind: 'town_case',
      caseId,
      ruleKey: XX_SMOKE_WINDOW_KEY,
      ruleVersion: 1,
      packVersion: '1',
      startEvent: 'xx.smoke_published',
      startDate: '2027-04-05',
      lengthUnit: 'days',
      lengthValue: 30,
      countingMethod: 'stored',
      computedDue: '2027-05-05',
      currentDue: '2027-05-05',
      source: 'pack_rule',
    })
    .returning({ id: clocks.id })
  return { caseId, clockId: clock?.id ?? '' }
}

describe('a rule version switch over a town case clock', () => {
  it('previews the clock under its own case', async () => {
    const { caseId, clockId } = await townClock()
    const preview = await previewRuleTransition(
      handle.db,
      SWITCH,
      '2027-04-10' as CivilDate,
      signal,
      loadPack(),
    )
    expect(preview.affected).toEqual([
      expect.objectContaining({
        applicationId: null,
        owner: { kind: 'town_case', id: caseId },
        clockId,
        oldDue: '2027-05-05',
      }),
    ])
  })

  it('replaces the clock with one under the new version for the same case', async () => {
    const { caseId, clockId } = await townClock()
    expect(await applyRuleTransition(handle.db, SYSTEM, SWITCH, signal, loadPack())).toEqual({
      ok: true,
      value: { affected: 1 },
    })
    const rows = await handle.db
      .select()
      .from(clocks)
      .where(and(eq(clocks.caseKind, 'town_case'), eq(clocks.caseId, caseId)))
    expect(rows.find((r) => r.id === clockId)).toMatchObject({ status: 'superseded' })
    expect(rows.find((r) => r.id !== clockId)).toMatchObject({ ruleVersion: 2, status: 'running' })
  })
})
