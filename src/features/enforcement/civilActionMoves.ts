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

export const CIVIL_ACTION_FILED = 'filed'

export function civilActionPayload(court: string, docket: string | null): Record<string, string> {
  return docket === null ? { court } : { court, docket }
}

function filingOf(row: typeof caseTransitions.$inferSelect): CivilActionFiling {
  const payload = row.payload as { court?: unknown; docket?: unknown }
  return {
    id: row.id,
    filedOn: row.effectiveOn as CivilDate,
    court: typeof payload.court === 'string' ? payload.court : '',
    docket: typeof payload.docket === 'string' ? payload.docket : null,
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
