import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { applyMigrations } from '@/db/migrate'
import { makeEmptyDb, type TestDb } from '@/test/db'
import { migrationsBefore } from '@/test/migrationsBefore'

const signal = new AbortController().signal
const opened: TestDb[] = []
const ACTOR = '00000000-0000-4000-8000-000000000001'

afterAll(async () => {
  await Promise.all(opened.map((h) => h.drop()))
})

interface SeedRow {
  kind?: string
  key?: string
  version: number
  status: 'draft' | 'published' | 'superseded'
  body: Record<string, unknown>
}

async function seedConfigBefore(rows: SeedRow[]) {
  const handle = await makeEmptyDb()
  opened.push(handle)
  expect(
    (await applyMigrations(handle.db, signal, await migrationsBefore('agency_contacts'))).ok,
  ).toBe(true)
  for (const row of rows) {
    await handle.db.execute(sql`insert into config_versions (kind, key, version, status, body, created_by)
      values (${row.kind ?? 'regional_contacts'}, ${row.key ?? 'default'}, ${row.version}, ${row.status}, ${JSON.stringify(row.body)}::jsonb, ${ACTOR})`)
  }
  expect((await applyMigrations(handle.db, signal)).ok).toBe(true)
  return async () =>
    (
      await handle.db.execute(
        sql`select kind, version, body from config_versions order by kind, version`,
      )
    ).rows
}

const DES = {
  name: 'NH Department of Environmental Services',
  mailingAddress: '1 Example Way, Alder Valley NH 03999',
}
const base = { key: 'default', commission: null, municipalities: [] }

describe('agency_contacts migration', () => {
  it('moves the stored agency contact under the NH agency key', async () => {
    const read = await seedConfigBefore([
      { version: 1, status: 'superseded', body: { ...base, nhDes: DES } },
      { version: 2, status: 'published', body: { ...base, nhDes: null } },
    ])
    expect((await read()).map((r) => r.body)).toEqual([
      { ...base, agencies: { nh_des: DES } },
      { ...base, agencies: {} },
    ])
  })

  it('migrates drafts, a missing nhDes and leaves other kinds alone', async () => {
    const read = await seedConfigBefore([
      { version: 1, status: 'published', body: { ...base, nhDes: DES, waterSuppliers: [] } },
      { version: 2, status: 'draft', body: { ...base } },
      { kind: 'town_profile', version: 1, status: 'published', body: { nhDes: DES } },
    ])
    expect(await read()).toEqual([
      {
        kind: 'regional_contacts',
        version: 1,
        body: { ...base, waterSuppliers: [], agencies: { nh_des: DES } },
      },
      { kind: 'regional_contacts', version: 2, body: { ...base, agencies: {} } },
      { kind: 'town_profile', version: 1, body: { nhDes: DES } },
    ])
  })
})
