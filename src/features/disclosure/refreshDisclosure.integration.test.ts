import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enforcementCases } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { moveDisclosureCase, openDisclosureCase } from '@/test/disclosureFixtures'
import { runClocksDaily } from '@/test/lifecycleFixtures'
import { XX_DEADLINE_DISCLOSURE_PACK } from '@/test/packs/xx/disclosure'
import { disclosedSql } from './disclosedSql'

const logNote = (day: string, expectedRowVersion: number) => ({
  transitionKey: 'log_note',
  day,
  expectedRowVersion,
})
let handle: TestDb
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  ref = await openDisclosureCase(handle.db, '2027-01-15', XX_DEADLINE_DISCLOSURE_PACK)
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

describe('keeping the stored disclosure in step with the rule', () => {
  it('takes a disclosed case off the list once its deadline passes', async () => {
    await moveDisclosureCase(handle.db, ref, logNote('2027-02-01', 2))
    expect(await listed()).toEqual([ref.id])
    await runClocksDaily(handle.db, '2027-07-16')
    expect(await listed()).toEqual([])
  })
})
