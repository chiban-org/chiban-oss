import { getTableName } from 'drizzle-orm'
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { CORE_SPECS } from '@/features/export/coreSpecs'

export interface ExportEntity {
  name: string
  table: PgTable
  file: string
  importMode: 'insert' | 'replace'
  orderBy: string[]
  refs: { column: string; entity: string }[]
  checkedRefs: { column: string; entity: string }[]
  polyRefs: { kindColumn: string; idColumn: string; map: Record<string, string | string[]> }[]
  omitColumns: string[]
  omitFill: Record<string, string>
}

export function polyTargets(target: string | string[]): string[] {
  return typeof target === 'string' ? [target] : target
}

export const SECRET_COLUMN_PATTERN = /(_enc|_hash|secret|token)$/

export const HASH_COLUMNS_ALLOWED = [
  'statement_sha256',
  'body_sha256',
  'file_sha256',
  'sha256',
  'input_hash',
  'content_hash',
]

export interface Spec {
  table: PgTable
  importMode?: ExportEntity['importMode']
  omit?: string[]
  fill?: Record<string, string>
  poly?: ExportEntity['polyRefs']
  checkedRefs?: ExportEntity['checkedRefs']
}

function orderColumns(table: PgTable): string[] {
  const config = getTableConfig(table)
  const composite = config.primaryKeys[0]?.columns.map((c) => c.name)
  if (composite !== undefined) return composite
  const primary = config.columns.filter((c) => c.primary).map((c) => c.name)
  return primary.length > 0 ? primary : config.columns.map((c) => c.name)
}

function build(spec: Spec): ExportEntity {
  const name = getTableName(spec.table)
  const config = getTableConfig(spec.table)
  return {
    name,
    table: spec.table,
    file: `data/${name}.ndjson`,
    importMode: spec.importMode ?? 'insert',
    orderBy: orderColumns(spec.table),
    refs: [
      ...config.foreignKeys.map((fk) => {
        const ref = fk.reference()
        return {
          column: ref.columns[0]?.name ?? '',
          entity: getTableName(ref.foreignTable),
        }
      }),
      ...(spec.checkedRefs ?? []),
    ],
    checkedRefs: spec.checkedRefs ?? [],
    polyRefs: spec.poly ?? [],
    omitColumns: [
      ...(spec.omit ?? []),
      ...config.columns.filter((c) => c.generated !== undefined).map((c) => c.name),
    ],
    omitFill: spec.fill ?? {},
  }
}

export const EXPORT_ENTITIES: ExportEntity[] = CORE_SPECS.map(build)

export function exportOrder(entities: ExportEntity[]): ExportEntity[] {
  const byName = new Map(entities.map((e) => [e.name, e]))
  const placed = new Set<string>()
  const visiting = new Set<string>()
  const result: ExportEntity[] = []
  const visit = (entity: ExportEntity): void => {
    if (placed.has(entity.name)) return
    if (visiting.has(entity.name))
      throw new AppError(ErrorIds.EXPORT_REF_CYCLE, 'export reference cycle', {
        entity: entity.name,
      })
    visiting.add(entity.name)
    for (const ref of entity.refs) {
      const target = byName.get(ref.entity)
      if (target !== undefined && target.name !== entity.name) visit(target)
    }
    visiting.delete(entity.name)
    placed.add(entity.name)
    result.push(entity)
  }
  for (const entity of [...entities].sort((a, b) => a.name.localeCompare(b.name))) visit(entity)
  return result
}
