import { randomUUID } from 'node:crypto'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Tx } from '@/db/client'
import { EXPORT_ENTITIES } from '@/features/export/entities'
import { insertAllEntities } from '@/features/export/insertEntities'
import { makeTestDb, type TestDb } from '@/test/db'

const signal = new AbortController().signal
const ROWS = 1201
const dialect = new PgDialect()
let handle: TestDb
let largestStatementRows = 0
let ids: string[] = []

const REQUEST_ID = '00000000-0000-4000-8000-000000000010'

function requestLine(): string {
  return JSON.stringify({
    id: REQUEST_ID,
    number: 'RTK-2027-0001',
    received_on: '2027-04-01',
    received_via: 'in_person',
    residency_statement_required: false,
    description: 'Minutes of the March meeting',
    status: 'open',
    state: 'open',
    state_category: 'open',
    response_due: { due: '2027-04-08', ruleKey: 'xx.rtk.response' },
    created_at: '2027-04-01T16:00:00Z',
    row_version: 1,
  })
}

function eventLine(id: string, deliveredFrom: string | null): string {
  return JSON.stringify({
    id,
    seq: ids.indexOf(id) + 1,
    case_kind: 'records_request',
    case_id: REQUEST_ID,
    event_key: 'received',
    effective_on: '2027-04-01',
    source: 'reserved',
    source_id: null,
    payload: {},
    delivered_from: deliveredFrom,
    recorded_at: '2027-04-01T16:00:00Z',
  })
}

function rowsIn(statement: Parameters<Tx['execute']>[0]): number {
  if (typeof statement === 'string') return 0
  const query = dialect.sqlToQuery(statement as Parameters<PgDialect['sqlToQuery']>[0])
  return Math.max(
    0,
    ...query.params.map((p) => {
      if (typeof p !== 'string' || !p.startsWith('[')) return 0
      return (JSON.parse(p) as unknown[]).length
    }),
  )
}

function counting(tx: Tx): Tx {
  return new Proxy(tx, {
    get(target, prop, receiver) {
      if (prop !== 'execute') return Reflect.get(target, prop, receiver) as unknown
      return (statement: Parameters<Tx['execute']>[0]) => {
        largestStatementRows = Math.max(largestStatementRows, rowsIn(statement))
        return target.execute(statement)
      }
    },
  })
}

beforeAll(async () => {
  handle = await makeTestDb()
  const dir = await mkdtemp(join(tmpdir(), 'self-ref-'))
  for (const entity of EXPORT_ENTITIES) await writeFile(join(dir, `${entity.name}.ndjson`), '')
  ids = Array.from({ length: ROWS }, () => randomUUID()).sort()
  const lines = ids.map((id, i) => eventLine(id, i === 0 ? (ids.at(-1) ?? null) : null))
  await writeFile(join(dir, 'case_events.ndjson'), `${lines.join('\n')}\n`)
  await writeFile(join(dir, 'rtk_requests.ndjson'), `${requestLine()}\n`)
  await handle.db.transaction((tx) => insertAllEntities(counting(tx), dir, signal))
}, 120_000)
afterAll(async () => {
  await handle.drop()
})

describe('importing a self-referencing table', () => {
  it('inserts it in batches rather than one statement for the whole table', () => {
    expect(largestStatementRows).toBeLessThanOrEqual(500)
  })

  it('keeps a reference to a row from a later batch', async () => {
    const rows = await handle.db.execute<{ delivered_from: string | null }>(
      sql`select delivered_from from case_events where id = ${ids[0] ?? ''}`,
    )
    expect(rows.rows).toEqual([{ delivered_from: ids.at(-1) }])
  })
})
