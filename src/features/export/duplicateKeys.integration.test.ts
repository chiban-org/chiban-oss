import { randomUUID } from 'node:crypto'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EXPORT_ENTITIES } from '@/features/export/entities'
import { insertAllEntities } from '@/features/export/insertEntities'
import { makeTestDb, type TestDb } from '@/test/db'

const signal = new AbortController().signal
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  await handle.drop()
})

function eventLine(id: string, payload: Record<string, unknown>): string {
  return JSON.stringify({
    id,
    seq: 1,
    case_kind: 'records_request',
    case_id: '00000000-0000-4000-8000-000000000010',
    event_key: 'received',
    effective_on: '2027-04-01',
    source: 'reserved',
    source_id: null,
    payload,
    delivered_from: null,
    recorded_at: '2027-04-01T16:00:00Z',
  })
}

async function archiveWithEvents(lines: string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'duplicate-keys-'))
  for (const entity of EXPORT_ENTITIES) await writeFile(join(dir, `${entity.name}.ndjson`), '')
  await writeFile(join(dir, 'case_events.ndjson'), `${lines.join('\n')}\n`)
  return dir
}

describe('restoring a self-referencing table with a repeated id', () => {
  it('refuses the archive and inserts neither row', async () => {
    const id = randomUUID()
    const dir = await archiveWithEvents([
      eventLine(id, { note: 'first' }),
      eventLine(id, { note: 'second' }),
    ])
    await expect(
      handle.db.transaction((tx) => insertAllEntities(tx, dir, signal)),
    ).rejects.toMatchObject({ entities: ['case_events'] })
    const rows = await handle.db.execute<{ n: number }>(
      sql`select count(*)::int as n from case_events`,
    )
    expect(rows.rows).toEqual([{ n: 0 }])
  })
})
