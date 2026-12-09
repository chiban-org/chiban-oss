import { and, eq, lt } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks, enforcementCases } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { openDisclosureCase } from '@/test/disclosureFixtures'
import { runClocksDaily } from '@/test/lifecycleFixtures'
import { XX_DISCLOSURE_PACK, XX_RECORDS_ACT_3 } from '@/test/packs/xx/disclosure'
import { disclosedSql } from './disclosedSql'

const PUBLIC_THIRTY_DAYS_AFTER_RECEIPT: StatePack = {
  ...XX_DISCLOSURE_PACK,
  manifest: {
    ...XX_DISCLOSURE_PACK.manifest,
    disclosure: [
      {
        caseKind: 'enforcement_case',
        disclosable: {
          fact: 'eventDate',
          event: 'received',
          onOrBefore: { daysBeforeTransition: 30 },
        },
        citation: XX_RECORDS_ACT_3,
      },
    ],
  },
}

let handle: TestDb
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  ref = await openDisclosureCase(handle.db, '2027-01-15', PUBLIC_THIRTY_DAYS_AFTER_RECEIPT)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function listed(): Promise<string[]> {
  const rows = await handle.db
    .select({ id: enforcementCases.id })
    .from(enforcementCases)
    .where(disclosedSql('enforcement_case', enforcementCases.id))
  return rows.map((r) => r.id)
}

async function clocksPastDue(day: string): Promise<number> {
  const rows = await handle.db
    .select({ id: clocks.id })
    .from(clocks)
    .where(and(eq(clocks.caseId, ref.id), lt(clocks.currentDue, day)))
  return rows.length
}

describe('a disclosure rule on the age of an event', () => {
  it('lists the case once the daily pass reaches the day the event is old enough', async () => {
    expect(await listed()).toEqual([])
    await runClocksDaily(handle.db, '2027-02-20')
    expect(await clocksPastDue('2027-02-20')).toBe(0)
    expect(await listed()).toEqual([ref.id])
  })
})
