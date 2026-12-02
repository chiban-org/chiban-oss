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
  it('moves enforcement appeals and restraints off the zba value', async () => {
    const handle = await makeEmptyDb()
    opened.push(handle)
    const before = await applyMigrations(
      handle.db,
      signal,
      await migrationsBefore('_board_derived_names'),
    )
    expect(before.ok).toBe(true)
    const q = async (text: ReturnType<typeof sql>) => (await handle.db.execute(text)).rows
    const caseId = '00000000-0000-4000-8000-000000000001'
    const appealId = '00000000-0000-4000-8000-000000000002'
    await q(sql`set session_replication_role = replica`)
    await q(
      sql`insert into enforcement_appeals (id, case_id, target_kind, target_id, filed_on, appellant_name, recorded_by)
        values (${appealId}, ${caseId}, 'order', ${caseId}, '2027-03-05', 'Fictional Appellant', ${caseId})`,
    )
    for (const issuer of ['zba', 'superior_court']) {
      await q(
        sql`insert into restraining_orders (appeal_id, issued_by, issued_on, document_id)
          values (${appealId}, ${issuer}, '2027-03-12', ${caseId})`,
      )
    }
    expect(await q(sql`select board from enforcement_appeals`)).toEqual([{ board: 'zba' }])
    await replayMigration(handle.db, '_board_derived_names')
    expect(await q(sql`select board from enforcement_appeals`)).toEqual([{ board: 'appeals' }])
    expect(await q(sql`select issued_by from restraining_orders order by issued_by`)).toEqual([
      { issued_by: 'appeals' },
      { issued_by: 'superior_court' },
    ])
    await replayMigration(handle.db, '_board_derived_names')
    expect(await q(sql`select issued_by from restraining_orders order by issued_by`)).toEqual([
      { issued_by: 'appeals' },
      { issued_by: 'superior_court' },
    ])
    await replayMigration(handle.db, '_appeals_board_default')
    expect(
      await q(
        sql`select column_default from information_schema.columns where table_name = 'enforcement_appeals' and column_name = 'board'`,
      ),
    ).toEqual([{ column_default: "'appeals'::text" }])
  })
})
