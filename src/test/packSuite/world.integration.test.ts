import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applicationDocumentItems } from '@/db/schema'
import { itemApplies, unmetItems } from '@/features/applications/documentChecklist'
import { documentItemsOf } from '@/features/applications/documentItemSchema'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { suiteCases } from '@/test/packSuite/suitePacks'
import {
  applicationTypeClassification,
  publishedTypeBody,
  submitScenario,
  suiteWorld,
} from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

useSuiteClock()
let handle: TestDb
beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe.each(suiteCases())('the suite world under %s', (id, suite) => {
  it('publishes every fixture type under its own pack', async () => {
    const world = await suiteWorld(handle.db, suite)
    const keys = ['BP', 'VAR', ...suite.scenarios.types.map((t) => t.key)]
    for (const key of keys) {
      const classification = await applicationTypeClassification(handle.db, key)
      expect(classification?.startsWith(`${suite.scenarios.packId}.`), key).toBe(true)
    }
    expect(world.suite.id).toBe(id)
  })

  it('submits the intake type with the fixture values', async () => {
    const world = await suiteWorld(handle.db, suite)
    const { typeKey, values, startDates } = suite.scenarios.intake
    const id = await submitScenario(handle.db, world, {
      typeKey,
      values,
      receivedOn: startDates[0] ?? ('2027-06-30' as CivilDate),
    })
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('files only the documents a real submission would block on', async () => {
    const world = await suiteWorld(handle.db, suite)
    const { typeKey, values, receivedOn } = suite.scenarios.permit
    const id = await submitScenario(handle.db, world, {
      typeKey,
      values,
      receivedOn,
    })
    const body = await publishedTypeBody(handle.db, typeKey)
    const items = documentItemsOf(body ?? {}).filter((item) => item.stage === 'to_file')
    const expected = unmetItems(items, ['to_file'], values).map((item) => item.key)
    const rows = await handle.db
      .select({ itemKey: applicationDocumentItems.itemKey })
      .from(applicationDocumentItems)
      .where(eq(applicationDocumentItems.applicationId, id))
    const filed = rows.map((row) => row.itemKey)
    expect(filed.sort()).toEqual(expected.sort())
    for (const item of items.filter((i) => i.requiredIf !== undefined && !itemApplies(i, values))) {
      expect(filed, item.key).not.toContain(item.key)
    }
  })
})
