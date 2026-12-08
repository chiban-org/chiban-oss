import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { clockAdjustments, clocks } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { PriorExtension } from '@/features/lifecycle/clocks/extensionKinds'
import {
  type PoolUse,
  poolMembers,
  poolRemaining,
} from '@/features/lifecycle/clocks/extensionPools'
import { loadPack } from '@/features/packs/loadPack'
import { type CivilDate, daysBetween } from '@/types/civilDate'

export interface FractionCap {
  clock: string
  numerator: number
  denominator: number
}

export async function priorExtensions(db: DbOrTx, clockId: string): Promise<PriorExtension[]> {
  const rows = await db
    .select({ kind: clockAdjustments.extensionKind, days: clockAdjustments.days })
    .from(clockAdjustments)
    .where(
      and(
        eq(clockAdjustments.clockId, clockId),
        isNull(clockAdjustments.supersededBy),
        isNotNull(clockAdjustments.extensionKind),
      ),
    )
  return rows.map((r) => ({ kind: r.kind ?? '', days: r.days ?? 0 }))
}

const ofCase = (ref: CaseRef) => and(eq(clocks.caseKind, ref.kind), eq(clocks.caseId, ref.id))

async function poolUses(db: DbOrTx, ref: CaseRef): Promise<PoolUse[]> {
  const rows = await db
    .select({ ruleKey: clocks.ruleKey, days: clockAdjustments.days })
    .from(clockAdjustments)
    .innerJoin(clocks, eq(clocks.id, clockAdjustments.clockId))
    .where(
      and(
        ofCase(ref),
        eq(clockAdjustments.kind, 'extension'),
        isNull(clockAdjustments.supersededBy),
      ),
    )
  return rows.map((r) => ({ ruleKey: r.ruleKey, days: r.days ?? 0 }))
}

export async function poolProblem(
  db: DbOrTx,
  ref: CaseRef,
  request: { ruleKeys: readonly string[]; days: number },
): Promise<'extension_pool_exhausted' | null> {
  const pack = loadPack()
  const uses = await poolUses(db, ref)
  for (const pool of pack.extensionPools ?? []) {
    const members = poolMembers(pack.rules, pool.key)
    const asked = request.ruleKeys.filter((k) => members.has(k)).length * request.days
    if (asked > 0 && asked > poolRemaining(pool, uses, members)) return 'extension_pool_exhausted'
  }
  return null
}

export async function latestClockOf(
  db: DbOrTx,
  ref: CaseRef,
  ruleKey: string,
): Promise<ClockRow | null> {
  const [row] = await db
    .select()
    .from(clocks)
    .where(and(ofCase(ref), eq(clocks.ruleKey, ruleKey)))
    .orderBy(desc(clocks.createdAt), desc(clocks.id))
    .limit(1)
  return row ?? null
}

export function lengthDays(
  clock: Pick<ClockRow, 'lengthUnit' | 'lengthValue' | 'startDate' | 'rolledFrom' | 'computedDue'>,
): number | null {
  if (clock.lengthUnit === 'days' && clock.lengthValue !== null) return clock.lengthValue
  const end = clock.rolledFrom ?? clock.computedDue
  return end === null ? null : daysBetween(clock.startDate as CivilDate, end as CivilDate)
}

export function fractionCap(lengthInDays: number, cap: FractionCap): number {
  return Math.floor((lengthInDays * cap.numerator) / cap.denominator)
}

async function groupedDays(db: DbOrTx, ref: CaseRef, kind: string): Promise<number> {
  const rows = await db
    .selectDistinct({ groupId: clockAdjustments.groupId, days: clockAdjustments.days })
    .from(clockAdjustments)
    .innerJoin(clocks, eq(clocks.id, clockAdjustments.clockId))
    .where(
      and(
        ofCase(ref),
        eq(clockAdjustments.extensionKind, kind),
        isNotNull(clockAdjustments.groupId),
        isNull(clockAdjustments.supersededBy),
      ),
    )
  return rows.reduce((sum, r) => sum + (r.days ?? 0), 0)
}

export async function fractionProblem(
  db: DbOrTx,
  ref: CaseRef,
  request: { kind: string; days: number; cap: FractionCap | undefined },
): Promise<'extension_fraction_exceeded' | null> {
  const { cap } = request
  if (cap === undefined) return null
  const named = await latestClockOf(db, ref, cap.clock)
  const length = named === null ? null : lengthDays(named)
  const used = await groupedDays(db, ref, request.kind)
  const over = length === null || used + request.days > fractionCap(length, cap)
  return over ? 'extension_fraction_exceeded' : null
}
