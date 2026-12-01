import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { applyMigrations } from '@/db/migrate'
import { makeEmptyDb, type TestDb } from '@/test/db'
import { insertConfigVersion } from '@/test/migrationSeeds'
import { migrationsBefore, replayMigration, seedApplicationRows } from '@/test/migrationsBefore'

const signal = new AbortController().signal
const opened: TestDb[] = []

afterAll(async () => {
  await Promise.all(opened.map((h) => h.drop()))
})

async function dbBefore(suffix: string): Promise<TestDb> {
  const handle = await makeEmptyDb()
  opened.push(handle)
  const old = await applyMigrations(handle.db, signal, await migrationsBefore(suffix))
  expect(old).toEqual({ ok: true, value: { applied: true } })
  return handle
}

describe('migration test scaffolding', () => {
  it('stops the journal before the named migration', async () => {
    const folder = await migrationsBefore('_local_options')
    const journal = JSON.parse(await readFile(path.join(folder, 'meta', '_journal.json'), 'utf8'))
    const tags = (journal.entries as { tag: string }[]).map((e) => e.tag)
    expect(tags).not.toContain('0133_local_options')
    expect(tags).toContain('0132_perpetual_molecule_man')
  })

  it('refuses a suffix that no migration has', async () => {
    await expect(migrationsBefore('_no_such_migration')).rejects.toThrow(
      'no migration ending with _no_such_migration in the journal',
    )
  })

  it('seeds one application per id under one project before migrating', async () => {
    const handle = await dbBefore('_local_options')
    const ids = [randomUUID(), randomUUID()]
    await seedApplicationRows(handle.db, ids)
    const rows = (
      await handle.db.execute(sql`select id, project_id from applications order by number`)
    ).rows as { id: string; project_id: string }[]
    expect(rows.map((r) => r.id)).toEqual(ids)
    expect(new Set(rows.map((r) => r.project_id)).size).toBe(1)
    expect(await applyMigrations(handle.db, signal)).toEqual({ ok: true, value: { applied: true } })
  })

  it('replays a named migration on a migrated database', async () => {
    const handle = await makeEmptyDb()
    opened.push(handle)
    expect(await applyMigrations(handle.db, signal)).toEqual({ ok: true, value: { applied: true } })
    await insertConfigVersion(handle, {
      kind: 'building_program',
      key: 'default',
      version: 1,
      status: 'published',
      publishedAt: new Date('2027-03-01T12:00:00Z'),
      body: { key: 'default', permitsEnabled: false, codeChoice: null, residents: 4000 },
    })
    await replayMigration(handle.db, '_local_options')
    const [row] = (await handle.db.execute(sql`select kind, body from config_versions`)).rows as {
      kind: string
      body: { values: Record<string, unknown> }
    }[]
    expect(row?.kind).toBe('local_options')
    expect(row?.body.values.building_permits).toBe(false)
  })
})
