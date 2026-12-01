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

describe('board functions migration', () => {
  it('gives existing boards the function of their kind and keeps one active board per unique function', async () => {
    const handle = await makeEmptyDb()
    opened.push(handle)
    const before = await applyMigrations(
      handle.db,
      signal,
      await migrationsBefore('_board_functions'),
    )
    expect(before.ok).toBe(true)
    const q = async (text: ReturnType<typeof sql>) => (await handle.db.execute(text)).rows
    await replayMigration(handle.db, '_board_functions')
    expect(await q(sql`select kind, board_function from boards order by kind`)).toEqual([
      { kind: 'planning_board', board_function: 'planning' },
      { kind: 'zba', board_function: 'appeals' },
    ])
    await expect(
      q(
        sql`insert into boards (kind, board_function, name, short_name) values ('review_panel', 'appeals', 'Second appeals body', 'Second')`,
      ),
    ).rejects.toMatchObject({
      cause: { code: '23505', constraint: 'boards_one_active_per_function_idx' },
    })
    await expect(
      q(
        sql`insert into boards (kind, board_function, name, short_name) values ('heritage_commission', 'advisory', 'Alder Pond Heritage Commission', 'Heritage')`,
      ),
    ).resolves.toBeDefined()
    await expect(
      q(
        sql`insert into boards (kind, board_function, name, short_name) values ('heritage_commission', 'advisory', 'Second Heritage Commission', 'Heritage 2')`,
      ),
    ).resolves.toBeDefined()
  })
})
