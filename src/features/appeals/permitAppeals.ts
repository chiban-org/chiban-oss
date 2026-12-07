import { and, asc, eq, isNotNull, isNull, notInArray } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { appeals } from '@/db/schema'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import type { AppealRoute, Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'

export type AppealRow = typeof appeals.$inferSelect

export type IssuanceRoute = AppealRoute & {
  from: { transitions: string[] }
  lifecycle: string
  linkKind: string
  openWith: string
}

const PERMIT_RESOLUTIONS: ReadonlyMap<string, string> = new Map([
  ['uphold', 'permit_upheld'],
  ['overturn', 'permit_revoked'],
])
const RESOLVING_PURPOSES: readonly string[] = ['uphold', 'overturn', 'withdraw']

export function issuanceRoutes(): IssuanceRoute[] {
  return activePack().appealRoutes.filter(
    (r): r is IssuanceRoute =>
      'transitions' in r.from &&
      r.lifecycle !== undefined &&
      r.linkKind !== undefined &&
      r.openWith !== undefined,
  )
}

export function onAppealCases(): boolean {
  return issuanceRoutes().length > 0
}

function lifecycleOf(row: AppealRow): Lifecycle | null {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) return null
  return pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
}

export function permitResolutionsOf(lifecycle: Lifecycle): LifecycleTransition[] {
  return lifecycle.transitions.filter(
    (t) => t.purpose !== undefined && PERMIT_RESOLUTIONS.has(t.purpose),
  )
}

function resolvesPermit(row: AppealRow): boolean {
  const lifecycle = lifecycleOf(row)
  return lifecycle !== null && permitResolutionsOf(lifecycle).length > 0
}

export async function openPermitAppeals(db: DbOrTx, applicationId: string): Promise<AppealRow[]> {
  const rows = await db
    .select()
    .from(appeals)
    .where(
      and(
        eq(appeals.applicationId, applicationId),
        isNotNull(appeals.lifecycleKey),
        notInArray(appeals.stateCategory, [...TERMINAL_CATEGORIES]),
      ),
    )
    .orderBy(asc(appeals.filedOn), asc(appeals.id))
  return rows.filter(resolvesPermit)
}

export async function legacyAppealOpen(db: DbOrTx, applicationId: string): Promise<boolean> {
  const open = await db
    .select({ id: appeals.id })
    .from(appeals)
    .where(
      and(
        eq(appeals.applicationId, applicationId),
        isNull(appeals.lifecycleKey),
        isNull(appeals.resolvedOn),
      ),
    )
    .limit(1)
  return open.length > 0
}

export async function permitAppealOpen(db: DbOrTx, applicationId: string): Promise<boolean> {
  if (await legacyAppealOpen(db, applicationId)) return true
  return (await openPermitAppeals(db, applicationId)).length > 0
}

export interface PermitAppealLine {
  id: string
  filedOn: CivilDate
  appellantName: string
  resolvedOn: CivilDate | null
  outcome: string | null
  lifecycleKey: string | null
  lifecycleVersion: number | null
  state: string | null
  stateCategory: AppealRow['stateCategory']
}

async function caseLine(db: DbOrTx, row: AppealRow, lifecycle: Lifecycle) {
  const purposeOf = (key: string) => lifecycle.transitions.find((t) => t.key === key)?.purpose
  const resolution = (await caseTransitionsFor(db, { kind: 'appeal', id: row.id }))
    .filter((m) => m.supersededAt === null)
    .filter((m) => RESOLVING_PURPOSES.includes(purposeOf(m.transitionKey) ?? ''))
    .at(-1)
  const purpose = resolution === undefined ? undefined : purposeOf(resolution.transitionKey)
  return {
    resolvedOn: (resolution?.effectiveOn as CivilDate | undefined) ?? null,
    outcome: purpose === undefined ? null : (PERMIT_RESOLUTIONS.get(purpose) ?? purpose),
  }
}

export async function permitAppealLines(
  db: DbOrTx,
  applicationId: string,
): Promise<PermitAppealLine[]> {
  const rows = await db
    .select()
    .from(appeals)
    .where(eq(appeals.applicationId, applicationId))
    .orderBy(asc(appeals.filedOn), asc(appeals.id))
  const lines: PermitAppealLine[] = []
  for (const row of rows) {
    const base = {
      id: row.id,
      filedOn: row.filedOn as CivilDate,
      appellantName: row.appellantName ?? '',
      lifecycleKey: row.lifecycleKey,
      lifecycleVersion: row.lifecycleVersion,
      state: row.state,
      stateCategory: row.stateCategory,
    }
    const lifecycle = lifecycleOf(row)
    if (lifecycle === null) {
      lines.push({ ...base, resolvedOn: row.resolvedOn as CivilDate | null, outcome: row.outcome })
    } else if (permitResolutionsOf(lifecycle).length > 0) {
      lines.push({ ...base, ...(await caseLine(db, row, lifecycle)) })
    }
  }
  return lines
}
