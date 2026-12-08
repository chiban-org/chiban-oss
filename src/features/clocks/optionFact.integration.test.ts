import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applications, clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import type { LocalOptionValues } from '@/features/packs/schema'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_OPTION_CLOCK, XX_OPTION_CLOCK_KEY } from '@/test/packs/xx/optionClock'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(XX_OPTION_CLOCK)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    pack: XX_OPTION_CLOCK,
    classificationKey: 'xx.board_variance',
  })
})
afterEach(async () => {
  await handle.drop()
})

async function clockKeysFiledUnder(applicability: LocalOptionValues | null): Promise<string[]> {
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
  await handle.db.update(applications).set({ applicability }).where(eq(applications.id, id))
  await handle.db.transaction((tx) =>
    startClocksFor(tx, id, 'application_accepted', '2027-03-02' as CivilDate, signal),
  )
  const rows = await handle.db.select().from(clocks).where(clocksOfApplication(id))
  return rows.map((c) => c.ruleKey)
}

describe('a clock gated on a local option', () => {
  it('starts the option-gated clock only for an application filed under the option', async () => {
    expect(await clockKeysFiledUnder({ 'xx.code': 'xx.code.b' })).toContain(XX_OPTION_CLOCK_KEY)
    expect(await clockKeysFiledUnder({ 'xx.code': 'xx.code.a' })).not.toContain(XX_OPTION_CLOCK_KEY)
  })

  it('reads the pack default for an application with no stored snapshot', async () => {
    expect(await clockKeysFiledUnder(null)).not.toContain(XX_OPTION_CLOCK_KEY)
  })
})
