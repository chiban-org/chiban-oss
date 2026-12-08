import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'

let handle: TestDb

beforeAll(async () => {
  handle = await makeTestDb()
})
afterAll(async () => {
  await handle.drop()
})

async function columnsPresent(pairs: readonly (readonly [string, string])[]): Promise<string[]> {
  const rows = await handle.db.execute<{ table_name: string; column_name: string }>(
    sql`select table_name, column_name from information_schema.columns where table_schema = 'public'`,
  )
  const present = new Set(rows.rows.map((r) => `${r.table_name}.${r.column_name}`))
  return pairs.map(([t, c]) => `${t}.${c}`).filter((name) => present.has(name))
}

async function tablesPresent(names: readonly string[]): Promise<string[]> {
  const rows = await handle.db.execute<{ table_name: string }>(
    sql`select table_name from information_schema.tables where table_schema = 'public'`,
  )
  const present = new Set(rows.rows.map((r) => r.table_name))
  return names.filter((name) => present.has(name))
}

describe('the phase 5 drops', () => {
  it('drops every replaced column', async () =>
    expect(
      await columnsPresent([
        ['enforcement_cases', 'status'],
        ['enforcement_cases', 'is_public'],
        ['enforcement_orders', 'status'],
        ['citations', 'status'],
        ['citations', 'response_due'],
        ['inspections', 'status'],
        ['rtk_requests', 'status'],
        ['rtk_requests', 'response_due'],
        ['rtk_requests', 'stated_due'],
        ['rtk_requests', 'open_due_on'],
        ['clocks', 'application_id'],
      ]),
    ).toEqual([]))

  it('drops every folded table', async () =>
    expect(await tablesPresent(['enforcement_civil_actions', 'hold_permit_actions'])).toEqual([]))

  it('keeps the snapshot dues Decision 6 keeps and the appeal side row dates', async () =>
    expect(
      await columnsPresent([
        ['order_service_recipients', 'answer_due'],
        ['order_court_steps', 'appeal_due'],
        ['cure_notices', 'cure_due'],
        ['citation_hearings', 'notice_due'],
        ['citation_final_orders', 'appeal_due'],
        ['enforcement_appeals', 'resolved_on'],
        ['enforcement_appeals', 'outcome'],
      ]),
    ).toHaveLength(7))
})
