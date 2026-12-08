import { randomUUID } from 'node:crypto'
import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clockAdjustments, clocks } from '@/db/schema'
import { requestedDays } from '@/features/lifecycle/clocks/extensionKinds'
import type { ClockRow, EffectContext, EffectDef } from '@/features/lifecycle/effects/types'
import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/clockExtensions/keys'
import { type CivilDate, daysBetween } from '@/types/civilDate'
import { err, ok } from '@/types/result'
import {
  type ExtensionTarget,
  extensionTarget,
  kindProblem,
  poolProblem,
  writeExtension,
} from './extendClock'

interface FractionCap {
  clock: string
  numerator: number
  denominator: number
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

async function namedClock(tx: Tx, ctx: EffectContext, ruleKey: string): Promise<ClockRow | null> {
  const [row] = await tx
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, ctx.case.kind),
        eq(clocks.caseId, ctx.case.id),
        eq(clocks.ruleKey, ruleKey),
      ),
    )
    .orderBy(desc(clocks.createdAt), desc(clocks.id))
    .limit(1)
  return row ?? null
}

async function groupedDays(tx: Tx, ctx: EffectContext, kind: string): Promise<number> {
  const rows = await tx
    .selectDistinct({ groupId: clockAdjustments.groupId, days: clockAdjustments.days })
    .from(clockAdjustments)
    .innerJoin(clocks, eq(clocks.id, clockAdjustments.clockId))
    .where(
      and(
        eq(clocks.caseKind, ctx.case.kind),
        eq(clocks.caseId, ctx.case.id),
        eq(clockAdjustments.extensionKind, kind),
        isNotNull(clockAdjustments.groupId),
        isNull(clockAdjustments.supersededBy),
      ),
    )
  return rows.reduce((sum, r) => sum + (r.days ?? 0), 0)
}

async function fractionExceeded(
  tx: Tx,
  ctx: EffectContext,
  request: { kind: string; days: number; cap: FractionCap },
): Promise<boolean> {
  const named = await namedClock(tx, ctx, request.cap.clock)
  const length = named === null ? null : lengthDays(named)
  if (length === null) return true
  const used = await groupedDays(tx, ctx, request.kind)
  return used + request.days > fractionCap(length, request.cap)
}

async function targetsOf(tx: Tx, ctx: EffectContext, params: Record<string, unknown>) {
  const targets: ExtensionTarget[] = []
  for (const clock of params.clocks as string[]) {
    const target = await extensionTarget(tx, ctx, { clock, kind: params.kind as string })
    if (!target.ok) return target
    targets.push(target.value)
  }
  return ok(targets)
}

export const EXTEND_CLOCKS: EffectDef = {
  paramsSchema: EFFECT_PARAMS.extend_clocks,
  async apply(tx, ctx, params) {
    const days = requestedDays(params, ctx.payload)
    if (days === null) return err('adjustment_refused')
    const targets = await targetsOf(tx, ctx, params)
    if (!targets.ok) return err(targets.error)
    for (const target of targets.value) {
      const problem = await kindProblem(tx, ctx, target, days)
      if (problem !== null) return err(problem)
    }
    const cap = params.capFractionOf as FractionCap | undefined
    const kind = params.kind as string
    if (cap !== undefined && (await fractionExceeded(tx, ctx, { kind, days, cap }))) {
      return err('extension_fraction_exceeded')
    }
    const pooled = await poolProblem(tx, ctx, targets.value, days)
    if (pooled !== null) return err(pooled)
    const groupId = randomUUID()
    for (const target of targets.value) {
      await writeExtension(tx, ctx, { target, days, detail: { groupId } })
    }
    return ok(undefined)
  },
}
