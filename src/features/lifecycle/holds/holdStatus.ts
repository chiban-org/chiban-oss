import { and, asc, inArray, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseHolds } from '@/db/schema'
import { type CaseRef, caseLabel } from '@/features/lifecycle/caseRef'
import { loadPack } from '@/features/packs/loadPack'
import { holdKindOf } from './holdKindRules'
import { suspendingHoldKinds } from './suspendingHolds'

export interface HoldStatus {
  label: string
  portalLabel: string
  suspends: boolean
}

export async function holdStatusesOf(
  db: DbOrTx,
  refs: readonly CaseRef[],
): Promise<Map<string, HoldStatus>> {
  const statuses = new Map<string, HoldStatus>()
  if (refs.length === 0) return statuses
  const pack = loadPack()
  const labelled = (pack.holdKinds ?? []).filter((k) => k.statusLabel !== undefined)
  if (labelled.length === 0) return statuses
  const wanted = new Set(refs.map(caseLabel))
  const suspending = suspendingHoldKinds(pack)
  const rows = await db
    .select()
    .from(caseHolds)
    .where(
      and(
        inArray(caseHolds.caseId, [...new Set(refs.map((r) => r.id))]),
        inArray(
          caseHolds.holdKind,
          labelled.map((k) => k.key),
        ),
        isNull(caseHolds.releasedOn),
      ),
    )
    .orderBy(asc(caseHolds.placedOn), asc(caseHolds.createdAt), asc(caseHolds.id))
  for (const row of rows) {
    const key = caseLabel({ kind: row.caseKind, id: row.caseId })
    const label = holdKindOf(pack, row.holdKind)?.statusLabel
    if (!wanted.has(key) || statuses.has(key) || label === undefined) continue
    statuses.set(key, {
      label,
      portalLabel: holdKindOf(pack, row.holdKind)?.portalStatusLabel ?? label,
      suspends: suspending.includes(row.holdKind),
    })
  }
  return statuses
}

export async function activeHoldStatus(db: DbOrTx, ref: CaseRef): Promise<HoldStatus | null> {
  return (await holdStatusesOf(db, [ref])).get(caseLabel(ref)) ?? null
}
