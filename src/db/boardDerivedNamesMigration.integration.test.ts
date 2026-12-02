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
  it('renames the stored town-party roles everywhere they are kept and keeps the issue-time hash', async () => {
    const handle = await makeEmptyDb()
    opened.push(handle)
    const before = await applyMigrations(
      handle.db,
      signal,
      await migrationsBefore('_board_derived_names'),
    )
    expect(before.ok).toBe(true)
    const q = async (text: ReturnType<typeof sql>) => (await handle.db.execute(text)).rows
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    await q(sql`set session_replication_role = replica`)
    for (const role of ['applicant', 'planning_board', 'municipal_officers']) {
      await q(
        sql`insert into decision_deliveries (application_id, decision_id, recipient_role, recipient_name)
          values (${id(1)}, ${id(2)}, ${role}, 'Fictional Recipient')`,
      )
    }
    await q(
      sql`insert into notice_sets (id, subject_kind, subject_id, anchor_date) values (${id(3)}, 'decision', ${id(2)}, '2027-04-01')`,
    )
    await q(
      sql`insert into notice_items (set_id, requirement_key, requirement_version, source, channel, roles, due_on, counting_method)
        values (${id(3)}, 'k', 1, 'pack_rule', 'mail', ARRAY['abutter_owner', 'planning_board', 'municipal_officers']::text[], '2027-05-01', 'calendar')`,
    )
    const resolver = [
      { code: 'regional_contacts_missing', role: 'municipal_officers' },
      { code: 'other', role: 'abutter_owner' },
    ]
    const snapshot = JSON.stringify({
      recipients: [
        { name: 'Fictional Board', roles: ['planning_board'] },
        { name: 'Fictional Owner', roles: ['abutter_owner'] },
      ],
    })
    await q(
      sql`insert into abutter_lists (id, application_id, version, status, strategy_key, strategy_version, resolver_key, resolver_version, drawn_on, layers, incomplete, snapshot, snapshot_sha256, created_by)
        values (${id(4)}, ${id(1)}, 1, 'issued', 's', 1, 'r', 1, '2027-04-01', '[]'::jsonb,
          ${JSON.stringify({ resolver })}::jsonb, ${snapshot}::jsonb, 'issue-time-hash', ${id(9)})`,
    )
    await q(
      sql`insert into abutter_list_recipients (list_id, origin_key, position, data)
        values (${id(4)}, 'o1', 0, ${JSON.stringify({ roles: ['planning_board', 'abutter_owner'] })}::jsonb)`,
    )
    await replayMigration(handle.db, '_board_derived_names')
    expect(
      await q(sql`select recipient_role from decision_deliveries order by recipient_role`),
    ).toEqual([
      { recipient_role: 'applicant' },
      { recipient_role: 'governing_body' },
      { recipient_role: 'planning_body' },
    ])
    expect(await q(sql`select roles from notice_items`)).toEqual([
      { roles: ['abutter_owner', 'planning_body', 'governing_body'] },
    ])
    expect(await q(sql`select data->'roles' as roles from abutter_list_recipients`)).toEqual([
      { roles: ['planning_body', 'abutter_owner'] },
    ])
    expect(await q(sql`select incomplete->'resolver' as resolver from abutter_lists`)).toEqual([
      {
        resolver: [
          { code: 'regional_contacts_missing', role: 'governing_body' },
          { code: 'other', role: 'abutter_owner' },
        ],
      },
    ])
    expect(
      await q(sql`select snapshot->'recipients' as recipients, snapshot_sha256 from abutter_lists`),
    ).toEqual([
      {
        recipients: [
          { name: 'Fictional Board', roles: ['planning_body'] },
          { name: 'Fictional Owner', roles: ['abutter_owner'] },
        ],
        snapshot_sha256: 'issue-time-hash',
      },
    ])
    await replayMigration(handle.db, '_board_derived_names')
    expect(await q(sql`select roles from notice_items`)).toEqual([
      { roles: ['abutter_owner', 'planning_body', 'governing_body'] },
    ])
  })
})
