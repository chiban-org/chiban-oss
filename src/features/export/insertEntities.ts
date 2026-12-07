import { createReadStream } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { sql } from 'drizzle-orm'
import { getTableConfig } from 'drizzle-orm/pg-core'
import type { Tx } from '@/db/client'
import {
  EXPORT_ENTITIES,
  type ExportEntity,
  exportOrder,
  polyTargets,
} from '@/features/export/entities'

const BATCH_ROWS = 500

function ident(name: string): string {
  return `"${name.replaceAll('"', '""')}"`
}

async function insertRows(tx: Tx, entity: ExportEntity, lines: string[]): Promise<void> {
  if (lines.length === 0) return
  const omitted = new Set(entity.omitColumns)
  const columns = getTableConfig(entity.table)
    .columns.map((c) => c.name)
    .filter((c) => !omitted.has(c))
  const fillColumns = Object.keys(entity.omitFill)
  const insertList = [...columns, ...fillColumns].map(ident).join(', ')
  const selectList = [...columns.map(ident), ...Object.values(entity.omitFill)].join(', ')
  const head = `insert into ${ident(entity.name)} (${insertList}) select ${selectList} from jsonb_populate_recordset(null::${ident(entity.name)}, `
  await tx.execute(sql`${sql.raw(head)}${`[${lines.join(',')}]`}::jsonb)`)
}

interface SelfRow {
  id: unknown
  line: string
  refs: unknown[]
}

function selfRowOf(line: string, selfColumns: readonly string[]): SelfRow {
  const fields = new Map(Object.entries(JSON.parse(line) as Record<string, unknown>))
  return { id: fields.get('id'), line, refs: selfColumns.map((c) => fields.get(c)) }
}

interface Placement {
  byId: Map<unknown, SelfRow>
  placed: Set<unknown>
  out: string[]
}

function pushReferences(
  row: SelfRow,
  into: Placement,
  stack: { row: SelfRow; expanded: boolean }[],
) {
  for (const ref of row.refs) {
    const target = into.byId.get(ref)
    if (target !== undefined && !into.placed.has(target.id)) {
      stack.push({ row: target, expanded: false })
    }
  }
}

function placeFrom(start: SelfRow, into: Placement): void {
  const stack: { row: SelfRow; expanded: boolean }[] = [{ row: start, expanded: false }]
  for (let top = stack.pop(); top !== undefined; top = stack.pop()) {
    if (top.expanded) {
      into.out.push(top.row.line)
    } else if (!into.placed.has(top.row.id)) {
      into.placed.add(top.row.id)
      stack.push({ row: top.row, expanded: true })
      pushReferences(top.row, into, stack)
    }
  }
}

export class DuplicateIds extends Error {
  readonly entities: string[]

  constructor(entities: string[]) {
    super('archive repeats a primary key')
    this.entities = entities
  }
}

function referencedFirst(
  entity: string,
  lines: string[],
  selfColumns: readonly string[],
): string[] {
  const rows = lines.map((line) => selfRowOf(line, selfColumns))
  const into: Placement = { byId: new Map(rows.map((r) => [r.id, r])), placed: new Set(), out: [] }
  if (into.byId.size !== rows.length) throw new DuplicateIds([entity])
  for (const row of rows) placeFrom(row, into)
  return into.out
}

async function readLines(path: string): Promise<string[]> {
  const out: string[] = []
  const rl = createInterface({ input: createReadStream(path), crlfDelay: Number.POSITIVE_INFINITY })
  for await (const line of rl) if (line.length > 0) out.push(line)
  return out
}

async function insertEntity(tx: Tx, entity: ExportEntity, path: string): Promise<void> {
  if (entity.importMode === 'replace') {
    await tx.execute(sql.raw(`delete from ${ident(entity.name)}`))
  }
  const read = await readLines(path)
  const selfColumns = entity.refs.filter((r) => r.entity === entity.name).map((r) => r.column)
  const lines = selfColumns.length === 0 ? read : referencedFirst(entity.name, read, selfColumns)
  for (let i = 0; i < lines.length; i += BATCH_ROWS) {
    await insertRows(tx, entity, lines.slice(i, i + BATCH_ROWS))
  }
}

async function resetSequences(tx: Tx): Promise<void> {
  const serials = await tx.execute<{ table_name: string; column_name: string }>(sql`
    select table_name, column_name from information_schema.columns
    where table_schema = 'public' and column_default like 'nextval%'`)
  const exported = new Set(EXPORT_ENTITIES.map((e) => e.name))
  for (const s of serials.rows) {
    if (!exported.has(s.table_name)) continue
    await tx.execute(
      sql.raw(
        `select setval(pg_get_serial_sequence('${ident(s.table_name)}', '${s.column_name}'), coalesce((select max(${ident(s.column_name)}) from ${ident(s.table_name)}), 0) + 1, false)`,
      ),
    )
  }
}

async function danglingPolyRefs(tx: Tx): Promise<string[]> {
  const dangling: string[] = []
  for (const entity of EXPORT_ENTITIES) {
    for (const poly of entity.polyRefs) {
      for (const [kind, target] of Object.entries(poly.map)) {
        const missing = polyTargets(target)
          .map(
            (table) =>
              `not exists (select 1 from ${ident(table)} x where x.id = t.${ident(poly.idColumn)})`,
          )
          .join(' and ')
        const found = await tx.execute<{ n: number }>(
          sql.raw(
            `select count(*)::int as n from ${ident(entity.name)} t where t.${ident(poly.kindColumn)} = '${kind}' and ${missing}`,
          ),
        )
        if ((found.rows[0]?.n ?? 0) > 0) {
          dangling.push(`${entity.name}.${poly.idColumn} (${kind})`)
        }
      }
    }
  }
  return dangling
}

async function danglingCheckedRefs(tx: Tx): Promise<string[]> {
  const dangling: string[] = []
  for (const entity of EXPORT_ENTITIES) {
    for (const ref of entity.checkedRefs) {
      const found = await tx.execute<{ n: number }>(
        sql.raw(
          `select count(*)::int as n from ${ident(entity.name)} t where t.${ident(ref.column)} is not null and not exists (select 1 from ${ident(ref.entity)} x where x.id = t.${ident(ref.column)})`,
        ),
      )
      if ((found.rows[0]?.n ?? 0) > 0) dangling.push(`${entity.name}.${ref.column}`)
    }
  }
  return dangling
}

export class DanglingRefs extends Error {
  readonly refs: string[]

  constructor(refs: string[]) {
    super('archive has references that do not resolve')
    this.refs = refs
  }
}

export async function insertAllEntities(
  tx: Tx,
  workDir: string,
  signal: AbortSignal,
): Promise<void> {
  for (const entity of exportOrder(EXPORT_ENTITIES)) {
    signal.throwIfAborted()
    await insertEntity(tx, entity, join(workDir, `${entity.name}.ndjson`))
  }
  await resetSequences(tx)
  const dangling = [...(await danglingPolyRefs(tx)), ...(await danglingCheckedRefs(tx))]
  if (dangling.length > 0) throw new DanglingRefs(dangling)
}
