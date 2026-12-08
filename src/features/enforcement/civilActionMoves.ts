import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

export interface CivilActionFiling {
  id: string
  filedOn: CivilDate
  court: string
  docket: string | null
}

const DOCKET_MARK = ', docket '

export function civilActionNote(court: string, docket: string | null): string {
  return docket === null ? court : `${court}${DOCKET_MARK}${docket}`
}

function filingOf(row: typeof caseTransitions.$inferSelect): CivilActionFiling {
  const payload = row.payload as { note?: unknown }
  const note = typeof payload.note === 'string' ? payload.note : ''
  const mark = note.lastIndexOf(DOCKET_MARK)
  return {
    id: row.id,
    filedOn: row.effectiveOn as CivilDate,
    court: mark === -1 ? note : note.slice(0, mark),
    docket: mark === -1 ? null : note.slice(mark + DOCKET_MARK.length),
  }
}

function filingKeys(): string[] {
  const keys = (loadPack().lifecycles ?? [])
    .filter((l) => l.caseKind === 'enforcement_case')
    .flatMap((l) => l.transitions.filter((t) => t.purpose === 'file_civil_action'))
    .map((t) => t.key)
  return [...new Set(keys)]
}

function filesCivilAction(row: {
  lifecycleKey: string
  lifecycleVersion: number
  transitionKey: string
}): boolean {
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  return lifecycle.transitions.some(
    (t) => t.key === row.transitionKey && t.purpose === 'file_civil_action',
  )
}

function filingRows(caseIds: string[], keys: string[]) {
  return and(
    eq(caseTransitions.caseKind, 'enforcement_case'),
    inArray(caseTransitions.caseId, caseIds),
    inArray(caseTransitions.transitionKey, keys),
    isNull(caseTransitions.supersededBy),
  )
}

export async function civilActionsOf(db: DbOrTx, caseId: string): Promise<CivilActionFiling[]> {
  const keys = filingKeys()
  if (keys.length === 0) return []
  const rows = await db
    .select()
    .from(caseTransitions)
    .where(filingRows([caseId], keys))
    .orderBy(asc(caseTransitions.effectiveOn), asc(caseTransitions.seq))
  return rows.filter(filesCivilAction).map(filingOf)
}

export async function casesWithCivilAction(
  db: DbOrTx,
  caseIds: readonly string[],
): Promise<Set<string>> {
  const keys = filingKeys()
  if (keys.length === 0 || caseIds.length === 0) return new Set()
  const rows = await db
    .select({
      caseId: caseTransitions.caseId,
      lifecycleKey: caseTransitions.lifecycleKey,
      lifecycleVersion: caseTransitions.lifecycleVersion,
      transitionKey: caseTransitions.transitionKey,
    })
    .from(caseTransitions)
    .where(filingRows([...caseIds], keys))
  return new Set(rows.filter(filesCivilAction).map((r) => r.caseId))
}
