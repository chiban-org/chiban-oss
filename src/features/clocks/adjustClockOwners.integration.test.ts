import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks, townCases } from '@/db/schema'
import { adjustClock } from '@/features/clocks/adjustClock'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_SMOKE_WINDOW_KEY,
  XX_TOWN_SMOKE_KEY,
  XX_TOWN_SMOKE_PACK,
} from '@/test/packs/xx/townSmoke'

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

async function townClock(): Promise<string> {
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
  const [clock] = await handle.db
    .insert(clocks)
    .values({
      caseKind: 'town_case',
      caseId: town?.id ?? '',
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
  return clock?.id ?? ''
}

describe('an adjustment to a town case clock', () => {
  it('refuses evidence that is not a record of the case instead of failing', async () => {
    const clockId = await townClock()
    const adjusted = await adjustClock(
      handle.db,
      world.admin,
      {
        clockId,
        kind: 'statutory_exception',
        days: 5,
        reason: 'Court order',
        evidenceDocumentId: randomUUID(),
        legalAuthority: { citation: 'Order 12', explanation: 'Stay of the window' },
      },
      signal,
    )
    expect(adjusted).toMatchObject({ ok: false, error: 'consent_evidence_required' })
  })

  it('records an adjustment with no evidence under the case', async () => {
    const clockId = await townClock()
    const adjusted = await adjustClock(
      handle.db,
      world.admin,
      {
        clockId,
        kind: 'statutory_exception',
        days: 5,
        reason: 'Court order',
        legalAuthority: { citation: 'Order 12', explanation: 'Stay of the window' },
      },
      signal,
    )
    expect(adjusted).toMatchObject({ ok: true, value: { newDue: '2027-05-10' } })
  })
})
