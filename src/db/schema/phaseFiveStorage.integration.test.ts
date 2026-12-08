import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseDisclosures } from '@/db/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { expectDbError } from '@/test/dbErrors'

let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  await handle.drop()
})

async function nullable(table: string, column: string): Promise<string | undefined> {
  const rows = await handle.db.execute<{ is_nullable: string }>(
    sql.raw(
      `SELECT is_nullable FROM information_schema.columns WHERE table_name = '${table}' AND column_name = '${column}'`,
    ),
  )
  return rows.rows[0]?.is_nullable
}

describe('phase 5 storage', () => {
  it('keeps one live disclosure per case and source', async () => {
    const ref = { caseKind: 'enforcement_case' as const, caseId: crypto.randomUUID() }
    const live = { ...ref, source: 'override' as const, decidedOn: '2027-02-01' }
    await handle.db
      .insert(caseDisclosures)
      .values({ ...live, disclosed: true, ground: 'Board vote' })
    await expectDbError(
      handle.db.insert(caseDisclosures).values({ ...live, disclosed: false, ground: 'Error' }),
      /case_disclosures_live_idx/,
    )
  })

  it('lets an appeal have no application', async () =>
    expect(await nullable('appeals', 'application_id')).toBe('YES'))

  it('references the move on each detail row', async () => {
    for (const table of [
      'order_service_events',
      'order_court_steps',
      'cure_notices',
      'citation_hearings',
      'citation_final_orders',
      'rtk_time_statements',
    ]) {
      expect(await nullable(table, 'case_transition_id')).toBe('YES')
    }
    expect(await nullable('enforcement_appeals', 'appeal_id')).toBe('YES')
  })
})
