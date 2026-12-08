import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { boards, clockAdjustments, clocks } from '@/db/schema'
import { type ExtensionDetail, recordAdjustment } from '@/features/clocks/adjustClock'
import { adjustmentAllowed } from '@/features/clocks/adjustmentKinds'
import { requireDue } from '@/features/clocks/clockDue'
import { calendarPolicy } from '@/features/clocks/townCalendar'
import { consentDocumentIds, revivable } from '@/features/lifecycle/clocks/extensionConsent'
import {
  actingAs,
  deciderActors,
  extendedDue,
  extensionDetailOf,
  extensionKindOf,
  extensionProblem,
  extensionReason,
  type PriorExtension,
  requestedDays,
} from '@/features/lifecycle/clocks/extensionKinds'
import {
  type PoolUse,
  poolMembers,
  poolRemaining,
} from '@/features/lifecycle/clocks/extensionPools'
import type { ClockRow, EffectContext, EffectDef } from '@/features/lifecycle/effects/types'
import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/clockExtensions/keys'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { ExtensionKind } from '@/features/packs/schema/vocabulary/clockExtensions'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type ExtensionError =
  | 'clock_not_open'
  | 'adjustment_refused'
  | 'no_due_date'
  | 'extension_kind_unknown'
  | 'extension_actor_refused'
  | 'extension_cap_exceeded'
  | 'extension_pool_exhausted'

export interface ExtensionTarget {
  clock: ClockRow
  rule: ClockRule
  kind: ExtensionKind
}

async function lapsedClock(tx: Tx, ctx: EffectContext, ruleKey: string): Promise<ClockRow | null> {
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
    .for('update')
  return row?.status === 'lapsed' ? row : null
}

function revives(target: ExtensionTarget, ctx: EffectContext): boolean {
  const lapsedOn = target.clock.currentDue as CivilDate
  return revivable(target.kind, lapsedOn, ctx.effectiveOn)
}

export async function extensionTarget(
  tx: Tx,
  ctx: EffectContext,
  scope: { clock: string; kind: string },
): Promise<Result<ExtensionTarget, ExtensionError>> {
  const { clock: clockKey, kind: kindKey } = scope
  const clock = (await ctx.openClock(clockKey)) ?? (await lapsedClock(tx, ctx, clockKey))
  if (clock === null) return err('clock_not_open')
  const rule = ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion)
  if (rule.kind !== 'clock' || !rule.extension.allowed || !adjustmentAllowed(rule, 'extension')) {
    return err('adjustment_refused')
  }
  const kind = extensionKindOf(rule, kindKey)
  if (kind === null) return err('extension_kind_unknown')
  if (clock.currentDue === null) return err('no_due_date')
  const target = { clock, rule, kind }
  if (clock.status === 'lapsed' && !revives(target, ctx)) return err('clock_not_open')
  return ok(target)
}

async function boardKindOf(tx: Tx, boardId: string): Promise<string | null> {
  const [board] = await tx.select({ kind: boards.kind }).from(boards).where(eq(boards.id, boardId))
  return board?.kind ?? null
}

export async function actorsOf(tx: Tx, ctx: EffectContext): Promise<string[]> {
  const by = ctx.decidedBy
  const boardKind = by.kind === 'body' ? await boardKindOf(tx, by.boardId) : null
  const roles = (loadPack().lifecycleRoles ?? []).map((r) => r.key)
  return deciderActors(by, boardKind, roles)
}

export async function priorExtensions(tx: Tx, clockId: string): Promise<PriorExtension[]> {
  const rows = await tx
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

export async function kindProblem(
  tx: Tx,
  ctx: EffectContext,
  target: ExtensionTarget,
  days: number,
): Promise<ExtensionError | null> {
  const actor = actingAs(target.kind, await actorsOf(tx, ctx))
  return extensionProblem(target.kind, await priorExtensions(tx, target.clock.id), { days, actor })
}

async function poolUses(tx: Tx, ctx: EffectContext): Promise<PoolUse[]> {
  const rows = await tx
    .select({ ruleKey: clocks.ruleKey, days: clockAdjustments.days })
    .from(clockAdjustments)
    .innerJoin(clocks, eq(clocks.id, clockAdjustments.clockId))
    .where(
      and(
        eq(clocks.caseKind, ctx.case.kind),
        eq(clocks.caseId, ctx.case.id),
        eq(clockAdjustments.kind, 'extension'),
        isNull(clockAdjustments.supersededBy),
      ),
    )
  return rows.map((r) => ({ ruleKey: r.ruleKey, days: r.days ?? 0 }))
}

export async function poolProblem(
  tx: Tx,
  ctx: EffectContext,
  targets: readonly ExtensionTarget[],
  days: number,
): Promise<'extension_pool_exhausted' | null> {
  const pack = loadPack()
  const uses = await poolUses(tx, ctx)
  for (const pool of pack.extensionPools ?? []) {
    const members = poolMembers(pack.rules, pool.key)
    const asked = targets.filter((t) => members.has(t.rule.key)).length * days
    if (asked > 0 && asked > poolRemaining(pool, uses, members)) return 'extension_pool_exhausted'
  }
  return null
}

export async function writeExtension(
  tx: Tx,
  ctx: EffectContext,
  scope: { target: ExtensionTarget; days: number; detail?: Partial<ExtensionDetail> },
): Promise<CivilDate> {
  const { target, days } = scope
  const calendar = await loadTownCalendar(tx, ctx.signal)
  const newDue = extendedDue(requireDue(target.clock), days, target.kind.unit, {
    counting: calendarPolicy(calendar, target.clock.countingProfile),
    holidays: calendar.asOf(target.clock.startDate as CivilDate),
  })
  await recordAdjustment(
    tx,
    ctx.recordedBy,
    target.clock,
    {
      kind: 'extension',
      days,
      newDue,
      reason: extensionReason(target.kind),
      extension: {
        ...extensionDetailOf(target.kind),
        ...(target.kind.consents === undefined
          ? {}
          : { consentDocumentIds: consentDocumentIds(target.kind, ctx.payload) }),
        revives: target.clock.status === 'lapsed',
        ...scope.detail,
      },
    },
    ctx.signal,
  )
  return newDue
}

export const EXTEND_CLOCK: EffectDef = {
  paramsSchema: EFFECT_PARAMS.extend_clock,
  async apply(tx, ctx, params) {
    const days = requestedDays(params, ctx.payload)
    if (days === null) return err('adjustment_refused')
    const target = await extensionTarget(tx, ctx, {
      clock: params.clock as string,
      kind: params.kind as string,
    })
    if (!target.ok) return err(target.error)
    const problem =
      (await kindProblem(tx, ctx, target.value, days)) ??
      (await poolProblem(tx, ctx, [target.value], days))
    if (problem !== null) return err(problem)
    await writeExtension(tx, ctx, { target: target.value, days })
    return ok(undefined)
  },
}
