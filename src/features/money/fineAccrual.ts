import { and, eq, inArray } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseHolds, enforcementFines } from '@/db/schema'
import { unionDays } from '@/features/lifecycle/holds/holdPause'
import type { Pack } from '@/features/packs/loadPack'
import { loadPack } from '@/features/packs/loadPack'
import { townToday } from '@/features/town/today'
import { addDays, type CivilDate, compareCivil, daysBetween } from '@/types/civilDate'

export interface AccruingFine {
  amountCents: number
  perDayCents: number | null
  accruesFrom: CivilDate | null
  accruesUntil: CivilDate | null
  capCents: number | null
  reducedToCents: number | null
}

export interface FinePause {
  from: CivilDate
  to: CivilDate | null
}

const earlier = (a: CivilDate, b: CivilDate) => (compareCivil(a, b) === -1 ? a : b)
const later = (a: CivilDate, b: CivilDate) => (compareCivil(a, b) === 1 ? a : b)

function accrualDays(from: CivilDate, through: CivilDate, paused: readonly FinePause[]): number {
  if (compareCivil(through, from) === -1) return 0
  const end = addDays(through, 1)
  const spans = paused.map((p) => ({
    from: later(p.from, from),
    to: earlier(p.to ?? end, end),
  }))
  return daysBetween(from, end) - unionDays(spans)
}

export function accruedFineCents(
  fine: AccruingFine,
  asOf: CivilDate,
  paused: readonly FinePause[],
): number {
  if (fine.reducedToCents !== null) return fine.reducedToCents
  if (fine.perDayCents === null || fine.accruesFrom === null) return fine.amountCents
  const through = fine.accruesUntil === null ? asOf : earlier(asOf, fine.accruesUntil)
  const total = fine.amountCents + fine.perDayCents * accrualDays(fine.accruesFrom, through, paused)
  return fine.capCents === null ? total : Math.min(total, fine.capCents)
}

export function accrues(fine: Pick<AccruingFine, 'perDayCents' | 'reducedToCents'>): boolean {
  return fine.perDayCents !== null && fine.reducedToCents === null
}

export const FINE_ACCRUAL_COLUMNS = {
  id: enforcementFines.id,
  caseId: enforcementFines.caseId,
  amountCents: enforcementFines.amountCents,
  perDayCents: enforcementFines.perDayCents,
  accruesFrom: enforcementFines.accruesFrom,
  accruesUntil: enforcementFines.accruesUntil,
  capCents: enforcementFines.capCents,
  reducedToCents: enforcementFines.reducedToCents,
}

export interface FineAccrualRow {
  id: string
  caseId: string
  amountCents: number
  perDayCents: number | null
  accruesFrom: string | null
  accruesUntil: string | null
  capCents: number | null
  reducedToCents: number | null
}

const NEVER = new AbortController().signal

export function pausingHoldKinds(pack: Pick<Pack, 'holdKinds'>): string[] {
  return (pack.holdKinds ?? []).filter((k) => k.pausesFineAccrual === true).map((k) => k.key)
}

async function pausesByCase(
  db: DbOrTx,
  caseIds: readonly string[],
): Promise<Map<string, FinePause[]>> {
  const kinds = pausingHoldKinds(loadPack())
  const out = new Map<string, FinePause[]>()
  if (kinds.length === 0 || caseIds.length === 0) return out
  const rows = await db
    .select({ caseId: caseHolds.caseId, from: caseHolds.placedOn, to: caseHolds.releasedOn })
    .from(caseHolds)
    .where(
      and(
        eq(caseHolds.caseKind, 'enforcement_case'),
        inArray(caseHolds.caseId, [...caseIds]),
        inArray(caseHolds.holdKind, kinds),
      ),
    )
  for (const row of rows) {
    const pause = { from: row.from as CivilDate, to: row.to as CivilDate | null }
    out.set(row.caseId, [...(out.get(row.caseId) ?? []), pause])
  }
  return out
}

function asFine(row: FineAccrualRow): AccruingFine {
  return {
    ...row,
    accruesFrom: row.accruesFrom as CivilDate | null,
    accruesUntil: row.accruesUntil as CivilDate | null,
  }
}

export async function accruedFines(
  db: DbOrTx,
  rows: readonly FineAccrualRow[],
  asOf?: CivilDate,
): Promise<Map<string, number>> {
  const accruing = rows.filter(accrues)
  const out = new Map(rows.map((row) => [row.id, row.reducedToCents ?? row.amountCents]))
  if (accruing.length === 0) return out
  const pauses = await pausesByCase(db, [...new Set(accruing.map((r) => r.caseId))])
  const on = asOf ?? (await townToday(db, new Date(), NEVER))
  for (const row of accruing) {
    out.set(row.id, accruedFineCents(asFine(row), on, pauses.get(row.caseId) ?? []))
  }
  return out
}
