import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks, townCases } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { appealsDailyJob } from '@/jobs/appealsDaily'
import { runJob } from '@/jobs/defineJob'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_SMOKE_WINDOW_KEY,
  XX_TOWN_SMOKE_KEY,
  XX_TOWN_SMOKE_PACK,
} from '@/test/packs/xx/townSmoke'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_TOWN_SMOKE_PACK)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function townCase(): Promise<string> {
  const [row] = await handle.db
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
  return row?.id ?? ''
}

async function windowClock(caseId: string, ruleKey: string): Promise<string> {
  const [row] = await handle.db
    .insert(clocks)
    .values({
      caseKind: 'town_case',
      caseId,
      ruleKey,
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
  return row?.id ?? ''
}

async function statusOf(id: string) {
  const [row] = await handle.db.select().from(clocks).where(eq(clocks.id, id))
  return row?.status
}

describe('the appeal expiry pass over clocks of other case kinds', () => {
  it('lapses a town case filing window and reports a bad clock without undoing the rest', async () => {
    const good = await windowClock(await townCase(), XX_SMOKE_WINDOW_KEY)
    const bad = await windowClock(await townCase(), 'xx.smoke.retired')
    const result = await runJob(
      handle.db,
      appealsDailyJob,
      { today: '2027-05-10' as CivilDate },
      signal,
    )
    expect(await statusOf(good)).toBe('lapsed')
    expect(await statusOf(bad)).toBe('running')
    expect(result).toMatchObject({ ok: false })
  })
})
