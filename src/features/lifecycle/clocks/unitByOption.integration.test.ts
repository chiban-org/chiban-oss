import { and, desc, eq, isNotNull } from 'drizzle-orm'
import { PgDatabase } from 'drizzle-orm/pg-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clocks, configVersions } from '@/db/schema'
import { localToUtc } from '@/features/inspections/zonedTime'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { townTimeZone } from '@/features/town/timeZone'
import { type CitationWorld, citationWorld, issuedCitation } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION, XX_CITATION_OPTIONS_ON } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

let handle: TestDb
let store: ObjectStore
let w: CitationWorld

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
})
afterEach(async () => {
  vi.restoreAllMocks()
  setActivePackForTest(null)
  await handle.drop()
})

async function issuedWith(businessDays: boolean) {
  await publishLocalOptions(handle.db, w.admin, {
    ...XX_CITATION_OPTIONS_ON,
    'xx.citation_business_days': businessDays,
  })
  const update = vi.spyOn(PgDatabase.prototype, 'update')
  const { citationId } = await issuedCitation(handle.db, store, w)
  const clockUpdates = update.mock.calls.filter(([table]) => table === clocks).length
  const [clock] = await handle.db
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, 'citation'),
        eq(clocks.caseId, citationId),
        eq(clocks.ruleKey, 'xx.enf.citation_response'),
      ),
    )
  return { clock, clockUpdates }
}

describe('a response length counted in business days when a local option holds', () => {
  it('inserts the clock in business days when the option holds at issue, and never rewrites it', async () => {
    const { clock, clockUpdates } = await issuedWith(true)
    expect(clock).toMatchObject({
      lengthUnit: 'business_days',
      lengthValue: 7,
      currentDue: '2027-03-16',
      computedDue: '2027-03-16',
    })
    expect(clockUpdates).toBe(0)
  })

  it('counts calendar days when the option is off', async () => {
    const { clock, clockUpdates } = await issuedWith(false)
    expect(clock).toMatchObject({ lengthUnit: 'days', lengthValue: 7, currentDue: '2027-03-12' })
    expect(clockUpdates).toBe(0)
  })

  it('reads the option in force at the issue minute, not later that day', async () => {
    await publishLocalOptions(handle.db, w.admin, {
      ...XX_CITATION_OPTIONS_ON,
      'xx.citation_business_days': true,
    })
    await publishLocalOptions(handle.db, w.admin, {
      ...XX_CITATION_OPTIONS_ON,
      'xx.citation_business_days': false,
    })
    const [latest] = await handle.db
      .select({ id: configVersions.id })
      .from(configVersions)
      .where(and(eq(configVersions.kind, 'local_options'), isNotNull(configVersions.publishedAt)))
      .orderBy(desc(configVersions.publishedAt))
      .limit(1)
    const afterIssue = localToUtc(
      '2027-03-05' as CivilDate,
      15 * 60,
      await townTimeZone(handle.db, signal),
    )
    await handle.db
      .update(configVersions)
      .set({ publishedAt: afterIssue })
      .where(eq(configVersions.id, latest?.id ?? ''))
    const { citationId } = await issuedCitation(handle.db, store, w)
    const [clock] = await handle.db
      .select()
      .from(clocks)
      .where(and(eq(clocks.caseKind, 'citation'), eq(clocks.caseId, citationId)))
      .orderBy(clocks.createdAt)
    expect(clock).toMatchObject({ lengthUnit: 'business_days', currentDue: '2027-03-16' })
  })
})
