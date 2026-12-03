import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { conditionsOpenForCase, conditionsOpenNow } from '@/features/citations/optionCutoff'
import { setActivePackForTest } from '@/features/packs/registry'
import type { LocalOptionCondition } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { type EnforcementWorld, setupEnforcementWorld } from '@/test/enforcementFixtures'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { XX_CITATION } from '@/test/packs/xx/citation'

const signal = new AbortController().signal
const CONDS: readonly LocalOptionCondition[] = [{ option: 'xx.code_board', is: true }]
let handle: TestDb
let world: EnforcementWorld

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  world = await setupEnforcementWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('option conditions for a case', () => {
  it('keeps conditions open for a case opened before the switch off', async () => {
    await publishLocalOptions(handle.db, world.admin, { 'xx.code_board': true })
    const before = new Date()
    await publishLocalOptions(handle.db, world.admin, { 'xx.code_board': false })
    const after = new Date(Date.now() + 1000)
    expect(await conditionsOpenNow(handle.db, CONDS, signal)).toBe(false)
    expect(await conditionsOpenForCase(handle.db, CONDS, before, signal)).toBe(true)
    expect(await conditionsOpenForCase(handle.db, CONDS, after, signal)).toBe(false)
  })

  it('is open now while the town has it on', async () => {
    await publishLocalOptions(handle.db, world.admin, { 'xx.code_board': true })
    expect(await conditionsOpenNow(handle.db, CONDS, signal)).toBe(true)
  })

  it('is closed for every case when the town never turned it on', async () => {
    expect(await conditionsOpenForCase(handle.db, CONDS, new Date('2020-01-01'), signal)).toBe(
      false,
    )
  })
})
