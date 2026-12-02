import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { recordDetermination } from '@/features/determinations/record'
import { setActivePackForTest } from '@/features/packs/registry'
import type { LocalOptionValues } from '@/features/packs/schema'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_OPTION_NOTICE, XX_OPTION_NOTICE_KEY } from '@/test/packs/xx/optionNotice'
import { deriveHearingNotices, drawAndIssueList, submitXxVariance } from '@/test/xxVarianceList'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(XX_OPTION_NOTICE)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    pack: XX_OPTION_NOTICE,
    classificationKey: 'xx.board_variance',
  })
})
afterEach(async () => {
  await handle.drop()
})

async function filedUnder(
  applicability: LocalOptionValues | null,
  answer: 'inside' | null,
): Promise<string> {
  const id = await submitXxVariance(handle.db, world)
  await handle.db.update(applications).set({ applicability }).where(eq(applications.id, id))
  if (answer !== null) {
    const recorded = await recordDetermination(
      handle.db,
      world.staff,
      { applicationId: id, key: 'xx.wetland_buffer', answer, reason: '', supplierKey: null },
      signal,
    )
    expect(recorded.ok).toBe(true)
  }
  expect((await drawAndIssueList(handle.db, world, id)).ok).toBe(true)
  return id
}

async function requirementKeysFiledUnder(applicability: LocalOptionValues | null) {
  const id = await filedUnder(applicability, 'inside')
  const items = await deriveHearingNotices(handle.db, id)
  if (!Array.isArray(items)) return items
  return items.map((i) => i.requirementKey)
}

describe('a notice requirement gated on a local option', () => {
  it('derives the option-gated notice only for an application filed under the option', async () => {
    expect(await requirementKeysFiledUnder({ 'xx.permits_issued': true })).toContain(
      XX_OPTION_NOTICE_KEY,
    )
    expect(await requirementKeysFiledUnder({ 'xx.permits_issued': false })).not.toContain(
      XX_OPTION_NOTICE_KEY,
    )
  })

  it('reads the pack default for an application with no stored snapshot', async () => {
    expect(await requirementKeysFiledUnder(null)).toContain(XX_OPTION_NOTICE_KEY)
  })

  it('does not ask for a determination that only an option-disabled rule needs', async () => {
    const off = await filedUnder({ 'xx.permits_issued': false }, null)
    const derived = await deriveHearingNotices(handle.db, off)
    expect(Array.isArray(derived)).toBe(true)
    const on = await filedUnder({ 'xx.permits_issued': true }, null)
    expect(await deriveHearingNotices(handle.db, on)).toEqual({
      ok: false,
      error: 'determination_missing',
    })
  })
})
