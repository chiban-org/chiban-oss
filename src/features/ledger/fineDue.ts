import { and, eq, inArray, lte, sql } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { enforcementFines, ledgerAllocations, ledgerEntries } from '@/db/schema'
import type { AllocationInput } from '@/features/ledger/types'
import {
  accruedFines,
  FINE_ACCRUAL_COLUMNS,
  type FineAccrualRow,
} from '@/features/money/fineAccrual'
import type { CivilDate } from '@/types/civilDate'

export async function fineDueCents(db: DbOrTx, fineId: string, asOf?: CivilDate): Promise<number> {
  return (await fineDueByIds(db, [fineId], asOf)).get(fineId) ?? 0
}

function paidOn(db: DbOrTx, fines: readonly FineAccrualRow[], postedThrough: CivilDate | null) {
  const ofFines = inArray(
    ledgerAllocations.fineId,
    fines.map((f) => f.id),
  )
  return db
    .select({
      fineId: ledgerAllocations.fineId,
      cents: sql<number>`coalesce(sum(${ledgerAllocations.amountCents}), 0)::int`,
    })
    .from(ledgerAllocations)
    .innerJoin(ledgerEntries, eq(ledgerEntries.id, ledgerAllocations.entryId))
    .where(
      postedThrough === null
        ? ofFines
        : and(ofFines, lte(ledgerEntries.businessDate, postedThrough)),
    )
    .groupBy(ledgerAllocations.fineId)
}

async function dueOf(
  db: DbOrTx,
  fines: readonly FineAccrualRow[],
  asOf: CivilDate | undefined,
  postedThrough: CivilDate | null = null,
): Promise<Map<string, number>> {
  if (fines.length === 0) return new Map()
  const [accrued, paid] = await Promise.all([
    accruedFines(db, fines, asOf),
    paidOn(db, fines, postedThrough),
  ])
  const paidBy = new Map(paid.map((p) => [p.fineId, p.cents]))
  return new Map(fines.map((f) => [f.id, (accrued.get(f.id) ?? 0) - (paidBy.get(f.id) ?? 0)]))
}

export async function fineDueByIds(
  db: DbOrTx,
  fineIds: readonly string[],
  asOf?: CivilDate,
): Promise<Map<string, number>> {
  if (fineIds.length === 0) return new Map()
  const fines = await db
    .select(FINE_ACCRUAL_COLUMNS)
    .from(enforcementFines)
    .where(inArray(enforcementFines.id, [...fineIds]))
  return await dueOf(db, fines, asOf)
}

export async function caseFineDueCents(
  db: DbOrTx,
  caseId: string,
  asOf: CivilDate,
): Promise<number> {
  const fines = await db
    .select(FINE_ACCRUAL_COLUMNS)
    .from(enforcementFines)
    .where(and(eq(enforcementFines.caseId, caseId), lte(enforcementFines.imposedOn, asOf)))
  const due = await dueOf(db, fines, asOf, asOf)
  return [...due.values()].reduce((sum, cents) => sum + Math.max(cents, 0), 0)
}

function fineDeltas(allocations: AllocationInput[]): Map<string, number> {
  const deltas = new Map<string, number>()
  for (const a of allocations) {
    if (a.targetKind !== 'fine' || a.fineId === undefined) continue
    deltas.set(a.fineId, (deltas.get(a.fineId) ?? 0) + a.amountCents)
  }
  return deltas
}

export async function lockFines(tx: Tx, allocations: AllocationInput[]): Promise<void> {
  const ids = [...fineDeltas(allocations).keys()]
  if (ids.length === 0) return
  await tx
    .select({ id: enforcementFines.id })
    .from(enforcementFines)
    .where(inArray(enforcementFines.id, ids))
    .orderBy(enforcementFines.id)
    .for('update')
}

export async function exceedsFineDue(
  tx: Tx,
  allocations: AllocationInput[],
  asOf: CivilDate,
): Promise<boolean> {
  for (const [fineId, delta] of fineDeltas(allocations)) {
    if (delta > 0 && delta > (await fineDueCents(tx, fineId, asOf))) return true
  }
  return false
}
