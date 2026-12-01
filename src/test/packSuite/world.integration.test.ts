import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applicationDocumentItems } from '@/db/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { releaseSuitePack, selectSuitePack } from '@/test/packSuite/selectPack'
import { suiteCases } from '@/test/packSuite/suitePacks'
import type { CivilDate } from '@/types/civilDate'

useSuiteClock()
let handle: TestDb
beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  await releaseSuitePack()
  await handle.drop()
})

describe.each(suiteCases())('the suite world under %s', (id, suite) => {
  it('registers the gates of the selected pack and no other', async () => {
    await selectSuitePack(suite)
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const gates = suiteGateLines(await suiteWorld(handle.db, suite))
    expect(gates.registered).toEqual(gates.expected)
    const { codeEditionGate } = suite.pack.manifest.roles.rules
    if (codeEditionGate !== null) {
      expect(gates.registered.some((line) => line.startsWith(`${codeEditionGate} |`))).toBe(true)
    }
  })

  it('names the boards from the pack fixture', async () => {
    await selectSuitePack(suite)
    const { suiteWorld } = await import('@/test/packSuite/world')
    const { activeBoards } = await import('@/features/boards/townBoards')
    await suiteWorld(handle.db, suite)
    const named = (await activeBoards(handle.db)).map((board) => ({
      kind: board.kind,
      name: board.name,
      shortName: board.shortName,
    }))
    for (const wanted of suite.scenarios.world.boardNames) expect(named).toContainEqual(wanted)
  })

  it('names the town from the pack fixture', async () => {
    await selectSuitePack(suite)
    const { suiteWorld } = await import('@/test/packSuite/world')
    const { getTownSettings } = await import('@/features/town/settings')
    await suiteWorld(handle.db, suite)
    const town = await getTownSettings(handle.db, new AbortController().signal)
    expect(town.ok ? town.value.name : null).toBe(suite.scenarios.world.townName)
  })

  it('publishes every fixture type under its own pack', async () => {
    await selectSuitePack(suite)
    const { applicationTypeClassification, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const keys = ['BP', 'VAR', ...suite.scenarios.types.map((t) => t.key)]
    for (const key of keys) {
      const classification = await applicationTypeClassification(handle.db, key)
      expect(classification?.startsWith(`${suite.scenarios.packId}.`), key).toBe(true)
    }
    expect(world.suite.id).toBe(id)
  })

  it('submits the intake type with the fixture values', async () => {
    await selectSuitePack(suite)
    const { submitScenario, suiteWorld } = await import('@/test/packSuite/world')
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
    await selectSuitePack(suite)
    const { publishedTypeBody, submitScenario, suiteWorld } = await import('@/test/packSuite/world')
    const { itemApplies, unmetItems } = await import('@/features/applications/documentChecklist')
    const { documentItemsOf } = await import('@/features/applications/documentItemSchema')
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
