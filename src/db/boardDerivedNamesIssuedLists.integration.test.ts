import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { applyMigrations } from '@/db/migrate'
import { makeEmptyDb, type TestDb } from '@/test/db'
import { expectDbError } from '@/test/dbErrors'
import { migrationsBefore, replayMigration, seedApplicationRows } from '@/test/migrationsBefore'

const signal = new AbortController().signal
const opened: TestDb[] = []

afterAll(async () => {
  await Promise.all(opened.map((h) => h.drop()))
})

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const APPLICATION = id(1)
const SUPERSEDED = id(2)
const ISSUED = id(3)
const GUARDS = [
  'abutter_lists_guard',
  'abutter_list_recipients_guard',
  'abutter_list_candidates_guard',
]

function snapshotWith(roles: string[]): string {
  return JSON.stringify({
    recipients: [
      { name: 'Fictional Board', roles },
      { name: 'Fictional Owner', roles: ['abutter_owner'] },
    ],
  })
}

async function seededBeforeRename(): Promise<TestDb> {
  const handle = await makeEmptyDb()
  opened.push(handle)
  const before = await applyMigrations(
    handle.db,
    signal,
    await migrationsBefore('_board_derived_names'),
  )
  expect(before.ok).toBe(true)
  await seedApplicationRows(handle.db, [APPLICATION])
  const resolver = JSON.stringify({
    resolver: [{ code: 'regional_contacts_missing', role: 'municipal_officers' }],
  })
  await handle.db.execute(
    sql`insert into abutter_lists (id, application_id, version, status, strategy_key, strategy_version, resolver_key, resolver_version, drawn_on, layers, incomplete, snapshot, snapshot_sha256, created_by)
      values (${ISSUED}, ${APPLICATION}, 2, 'issued', 's', 1, 'r', 1, '2027-04-02', '[]'::jsonb,
        ${resolver}::jsonb, ${snapshotWith(['planning_board'])}::jsonb, 'issued-hash', ${id(9)})`,
  )
  await handle.db.execute(
    sql`insert into abutter_lists (id, application_id, version, status, strategy_key, strategy_version, resolver_key, resolver_version, drawn_on, layers, incomplete, snapshot, snapshot_sha256, superseded_by, created_by)
      values (${SUPERSEDED}, ${APPLICATION}, 1, 'superseded', 's', 1, 'r', 1, '2027-04-01', '[]'::jsonb,
        '{}'::jsonb, ${snapshotWith(['municipal_officers'])}::jsonb, 'superseded-hash', ${ISSUED}, ${id(9)})`,
  )
  for (const [list, role] of [
    [ISSUED, 'planning_board'],
    [SUPERSEDED, 'municipal_officers'],
  ] as const) {
    await handle.db.execute(
      sql`insert into abutter_list_recipients (list_id, origin_key, position, data)
        values (${list}, 'o1', 0, ${JSON.stringify({ roles: [role, 'abutter_owner'] })}::jsonb)`,
    )
  }
  return handle
}

async function guardsEnabled(handle: TestDb) {
  return (
    await handle.db.execute(
      sql`select tgname, tgenabled from pg_trigger where tgname in (${sql.join(
        GUARDS.map((g) => sql`${g}`),
        sql`, `,
      )}) order by tgname`,
    )
  ).rows
}

async function expectGuardsRefuseEdits(handle: TestDb) {
  for (const list of [ISSUED, SUPERSEDED]) {
    await expectDbError(
      handle.db.execute(
        sql`update abutter_list_recipients set position = position where list_id = ${list}`,
      ),
      /E_DB_003/,
    )
  }
  await expectDbError(
    handle.db.execute(sql`update abutter_lists set snapshot = snapshot where id = ${ISSUED}`),
    /E_DB_003/,
  )
}

async function storedLists(handle: TestDb) {
  return (
    await handle.db.execute(
      sql`select l.status, l.snapshot->'recipients'->0->'roles' as snapshot_roles, l.snapshot_sha256,
          l.incomplete->'resolver' as resolver, r.data->'roles' as recipient_roles
        from abutter_lists l join abutter_list_recipients r on r.list_id = l.id
        order by l.version`,
    )
  ).rows
}

const RENAMED = [
  {
    status: 'superseded',
    snapshot_roles: ['governing_body'],
    snapshot_sha256: 'superseded-hash',
    resolver: null,
    recipient_roles: ['governing_body', 'abutter_owner'],
  },
  {
    status: 'issued',
    snapshot_roles: ['planning_body'],
    snapshot_sha256: 'issued-hash',
    resolver: [{ code: 'regional_contacts_missing', role: 'governing_body' }],
    recipient_roles: ['planning_body', 'abutter_owner'],
  },
]

const ALL_ENABLED = GUARDS.map((tgname) => ({ tgname, tgenabled: 'O' })).sort((a, b) =>
  a.tgname.localeCompare(b.tgname),
)

describe('board derived names migration on issued and superseded abutter lists', () => {
  it('renames the stored roles with the list guards active and leaves the guards on', async () => {
    const handle = await seededBeforeRename()
    expect(await guardsEnabled(handle)).toEqual(ALL_ENABLED)
    await expectGuardsRefuseEdits(handle)
    await replayMigration(handle.db, '_board_derived_names')
    expect(await storedLists(handle)).toEqual(RENAMED)
    expect(await guardsEnabled(handle)).toEqual(ALL_ENABLED)
    await expectGuardsRefuseEdits(handle)
    await replayMigration(handle.db, '_board_derived_names')
    expect(await storedLists(handle)).toEqual(RENAMED)
  })

  it('upgrades through the migrator from before the rename', async () => {
    const handle = await seededBeforeRename()
    const upgraded = await applyMigrations(handle.db, signal)
    expect(upgraded).toEqual({ ok: true, value: { applied: true } })
    expect(await storedLists(handle)).toEqual(RENAMED)
    expect(await guardsEnabled(handle)).toEqual(ALL_ENABLED)
  })
})
