import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { applyMigrations } from '@/db/migrate'
import { makeEmptyDb, type TestDb } from '@/test/db'
import { migrationsBefore, replayMigration } from '@/test/migrationsBefore'

const signal = new AbortController().signal
const opened: TestDb[] = []

afterAll(async () => {
  await Promise.all(opened.map((h) => h.drop()))
})

describe('board derived names migration', () => {
  it('renames stored appeal nodes and leaves the other kinds alone', async () => {
    const handle = await makeEmptyDb()
    opened.push(handle)
    const before = await applyMigrations(
      handle.db,
      signal,
      await migrationsBefore('_board_derived_names'),
    )
    expect(before.ok).toBe(true)
    const q = async (text: ReturnType<typeof sql>) => (await handle.db.execute(text)).rows
    const old = [
      'zba_decision',
      'pb_decision',
      'zba_appeal',
      'administrative_decision',
      'court_petition',
    ]
    for (const [i, kind] of old.entries()) {
      await q(
        sql`insert into appeal_nodes (kind, occurred_on, created_at) values (${kind}, ${`2027-05-0${String(i + 1)}`}, now())`,
      )
    }
    await replayMigration(handle.db, '_board_derived_names')
    expect(await q(sql`select kind from appeal_nodes order by occurred_on`)).toEqual(
      [
        'appeals_decision',
        'planning_decision',
        'board_appeal',
        'administrative_decision',
        'court_petition',
      ].map((kind) => ({ kind })),
    )
  })
})
