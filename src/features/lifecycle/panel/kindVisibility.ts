import type { DbOrTx } from '@/db/client'
import { hasFullRecordAccess } from '@/features/access/roles'
import type { Actor } from '@/features/auth/actor'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { REQUESTS_PATH } from '@/features/rtk/requestListParams'
import { mayOpen } from '@/features/staffNav/navItems'
import { loadNavViewer } from '@/features/staffNav/viewer'

const ENFORCEMENT_PATH = '/staff/enforcement'

const KIND_PAGES: ReadonlyMap<CaseKind, string | null> = new Map([
  ['enforcement_case', ENFORCEMENT_PATH],
  ['enforcement_order', ENFORCEMENT_PATH],
  ['citation', ENFORCEMENT_PATH],
  ['inspection', null],
  ['records_request', REQUESTS_PATH],
  ['recorded_instrument', ENFORCEMENT_PATH],
])

export function hasKindVisibility(kind: CaseKind): boolean {
  return KIND_PAGES.has(kind)
}

async function opensKindPage(
  db: DbOrTx,
  actor: Actor,
  kind: CaseKind,
  signal: AbortSignal,
): Promise<boolean> {
  if (actor.kind !== 'staff' || !hasFullRecordAccess(actor)) return false
  const page = KIND_PAGES.get(kind) ?? null
  return page === null || mayOpen(page, await loadNavViewer(db, actor, signal))
}

export async function kindCaseVisibility(
  db: DbOrTx,
  ref: CaseRef,
  actor: Actor,
  signal: AbortSignal,
): Promise<'visible' | 'forbidden' | null> {
  if ((await loadCaseRow(db, ref)) === null) return null
  return (await opensKindPage(db, actor, ref.kind, signal)) ? 'visible' : 'forbidden'
}
