import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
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

export interface HoldRead {
  suspended: boolean
  status: HoldStatus | null
}

const NOT_HELD: HoldRead = { suspended: false, status: null }

export async function holdReadsOf(
  db: DbOrTx,
  refs: readonly CaseRef[],
): Promise<Map<string, HoldRead>> {
  const reads = new Map<string, HoldRead>()
  const pack = loadPack()
  const suspending = suspendingHoldKinds(pack)
  const kinds = [
    ...new Set([
      ...suspending,
      ...(pack.holdKinds ?? []).filter((k) => k.statusLabel !== undefined).map((k) => k.key),
    ]),
  ]
  if (refs.length === 0 || kinds.length === 0) return reads
  const rows = await db
    .select()
    .from(caseHolds)
    .where(
      and(
        inArray(caseHolds.caseId, [...new Set(refs.map((r) => r.id))]),
        inArray(caseHolds.holdKind, kinds),
        isNull(caseHolds.releasedOn),
      ),
    )
    .orderBy(asc(caseHolds.placedOn), asc(caseHolds.createdAt), asc(caseHolds.id))
  const wanted = new Set(refs.map(caseLabel))
  for (const row of rows) {
    const key = caseLabel({ kind: row.caseKind, id: row.caseId })
    if (!wanted.has(key)) continue
    const known = reads.get(key) ?? NOT_HELD
    const kind = holdKindOf(pack, row.holdKind)
    const suspends = suspending.includes(row.holdKind)
    const label = kind?.statusLabel
    reads.set(key, {
      suspended: known.suspended || suspends,
      status:
        known.status ??
        (label === undefined
          ? null
          : { label, portalLabel: kind?.portalStatusLabel ?? label, suspends }),
    })
  }
  return reads
}

export function holdReadOf(reads: ReadonlyMap<string, HoldRead>, ref: CaseRef): HoldRead {
  return reads.get(caseLabel(ref)) ?? NOT_HELD
}

export async function holdStatusesOf(
  db: DbOrTx,
  refs: readonly CaseRef[],
): Promise<Map<string, HoldStatus>> {
  const statuses = new Map<string, HoldStatus>()
  for (const [key, read] of await holdReadsOf(db, refs)) {
    if (read.status !== null) statuses.set(key, read.status)
  }
  return statuses
}

export async function activeHoldStatus(db: DbOrTx, ref: CaseRef): Promise<HoldStatus | null> {
  return holdReadOf(await holdReadsOf(db, [ref]), ref).status
}

export async function suspendedCaseIds(
  db: DbOrTx,
  ids: readonly string[],
): Promise<ReadonlySet<string>> {
  const reads = await holdReadsOf(
    db,
    ids.map((id) => ({ kind: 'application', id })),
  )
  return new Set(ids.filter((id) => holdReadOf(reads, { kind: 'application', id }).suspended))
}

export async function heldSuspended(db: DbOrTx, ref: CaseRef): Promise<boolean> {
  const kinds = suspendingHoldKinds(loadPack())
  if (kinds.length === 0) return false
  const [row] = await db
    .select({ id: caseHolds.id })
    .from(caseHolds)
    .where(
      and(
        eq(caseHolds.caseKind, ref.kind),
        eq(caseHolds.caseId, ref.id),
        inArray(caseHolds.holdKind, [...kinds]),
        isNull(caseHolds.releasedOn),
      ),
    )
    .limit(1)
  return row !== undefined
}
