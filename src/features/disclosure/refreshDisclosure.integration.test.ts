import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enforcementCases } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { moveDisclosureCase, openDisclosureCase } from '@/test/disclosureFixtures'
import { runClocksDaily } from '@/test/lifecycleFixtures'
import { XX_DEADLINE_DISCLOSURE_PACK, XX_NO_DISCLOSURE_PACK } from '@/test/packs/xx/disclosure'
import { disclosedSql } from './disclosedSql'
import { disclosureOf } from './disclosureOf'

const signal = new AbortController().signal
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

  it('takes a case off the list when its pack drops the rule', async () => {
    await moveDisclosureCase(handle.db, ref, logNote('2027-02-01', 2))
    expect(await listed()).toEqual([ref.id])
    setActivePackForTest({
      ...XX_NO_DISCLOSURE_PACK,
      manifest: {
        ...XX_NO_DISCLOSURE_PACK.manifest,
        lifecycles: XX_DEADLINE_DISCLOSURE_PACK.manifest.lifecycles,
      },
    })
    await moveDisclosureCase(handle.db, ref, logNote('2027-02-02', 3))
    expect(await listed()).toEqual([])
    expect(await disclosureOf(handle.db, ref, signal)).toMatchObject({ source: 'none' })
  })

  it('drops the stored result of a removed rule in the daily pass', async () => {
    await moveDisclosureCase(handle.db, ref, logNote('2027-02-01', 2))
    setActivePackForTest(XX_NO_DISCLOSURE_PACK)
    await runClocksDaily(handle.db, '2027-02-03')
    expect(await listed()).toEqual([])
  })

  it('lists a case disclosable from the day it opens', async () => {
    expect(await listed()).toEqual([ref.id])
  })

  it('keeps a case off the list when a note is backdated before its deadline', async () => {
    await runClocksDaily(handle.db, '2027-07-16')
    expect(await listed()).toEqual([])
    await moveDisclosureCase(handle.db, ref, {
      ...logNote('2027-02-01', 2),
      recordedOn: '2027-07-20',
    })
    expect(await listed()).toEqual([])
  })
})
