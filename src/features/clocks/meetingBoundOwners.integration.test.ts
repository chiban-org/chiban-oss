import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks, townCases } from '@/db/schema'
import { recomputeMeetingBoundClocks } from '@/features/clocks/recomputeMeetingBound'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_MEETING_NOTICE_SETTING,
  XX_NOTICED_MEETING_KEY,
} from '@/test/packs/xx/meetingNoticeSetting'
import { XX_TOWN_SMOKE_KEY, XX_TOWN_SMOKE_PACK } from '@/test/packs/xx/townSmoke'

const signal = new AbortController().signal
const smokeRules = XX_TOWN_SMOKE_PACK.manifest.rules
const PACK: StatePack = {
  ...XX_TOWN_SMOKE_PACK,
  manifest: {
    ...XX_TOWN_SMOKE_PACK.manifest,
    rules: [
      ...smokeRules,
      ...XX_MEETING_NOTICE_SETTING.manifest.rules.filter(
        (r) => !smokeRules.some((s) => s.key === r.key),
      ),
    ],
  },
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

async function townCaseWithMeetingClock(): Promise<{ caseId: string; clockId: string }> {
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
      ruleKey: XX_NOTICED_MEETING_KEY,
      ruleVersion: 1,
      packVersion: '1',
      startEvent: 'application_received',
      startDate: '2027-04-01',
      lengthUnit: 'days',
      lengthValue: 30,
      countingMethod: 'stored',
      computedDue: '2027-06-30',
      currentDue: '2027-06-30',
      source: 'pack_rule',
    })
    .returning({ id: clocks.id })
  return { caseId, clockId: clock?.id ?? '' }
}

describe('a meeting change over a town case clock bound to the next regular meeting', () => {
  it('recomputes the clock for its own case', async () => {
    const { caseId, clockId } = await townCaseWithMeetingClock()
    await handle.db.transaction((tx) => recomputeMeetingBoundClocks(tx, 'land_board', signal))
    const rows = await handle.db
      .select()
      .from(clocks)
      .where(and(eq(clocks.caseKind, 'town_case'), eq(clocks.caseId, caseId)))
    expect(rows.find((r) => r.id === clockId)).toMatchObject({ status: 'superseded' })
    expect(rows.find((r) => r.id !== clockId)).toMatchObject({
      status: 'running',
      caseKind: 'town_case',
      startDate: '2027-04-01',
    })
  })
})
