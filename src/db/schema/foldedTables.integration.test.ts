import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '@/db/client'
import { makeTestDb, type TestDb } from '@/test/db'

let handle: TestDb

async function tableNames(db: Db): Promise<string[]> {
  const result = await db.execute(
    sql`select table_name from information_schema.tables where table_schema = 'public'`,
  )
  return result.rows.map((r) => String(r.table_name))
}

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  await handle.drop()
})

describe('the map amendment tables', () => {
  it.each([
    'map_amendment_recommendations',
    'legislative_transmittals',
    'legislative_actions',
    'legislative_review_requests',
  ])('has dropped %s', async (table) => {
    expect(await tableNames(handle.db)).not.toContain(table)
  })

  it.each(['legislative_hearings', 'notice_locations'])('keeps %s', async (table) => {
    expect(await tableNames(handle.db)).toContain(table)
  })
})
