import { and, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import { followUpRuleKeys } from '@/features/clocks/followUpKeys'
import type { DecisionFacts } from '@/features/clocks/startFacts'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { evaluateCondition } from '@/features/lifecycle/facts/evaluate'
import type { FactContext } from '@/features/lifecycle/facts/types'
import { pausedClockIds } from '@/features/lifecycle/holds/caseHolds'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import type { CaseEventRow } from '@/features/lifecycle/store/events'
import { type Pack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { Lifecycle, StateCategory } from '@/features/packs/schema/lifecycle'
import { eventsForClock, reportClockChange } from './clockChange'
import { satisfiedOn } from './satisfiers'

export interface ClockStepInput {
  ref: CaseRef
  lifecycle: Lifecycle
  emitted: readonly CaseEventRow[]
  entered: StateCategory | null
  keepsFollowUps?: boolean
  decisionFacts: DecisionFacts
  now?: Date
}

const OPEN = ['running', 'overdue'] as const

export async function openClocks(tx: Tx, ref: CaseRef): Promise<ClockRow[]> {
  return (await clocksForCase(tx, ref)).filter(
    (c) => c.status === 'running' || c.status === 'overdue',
  )
}

export async function endableClocks(tx: Tx, ref: CaseRef): Promise<ClockRow[]> {
  const paused = await pausedClockIds(tx, ref)
  return (await clocksForCase(tx, ref)).filter(
    (c) => c.status === 'running' || c.status === 'overdue' || paused.has(c.id),
  )
}

export function clockRuleOf(pack: Pack, clock: ClockRow): ClockRule | null {
  const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
  return rule.kind === 'clock' ? rule : null
}

function cancelledOn(rule: ClockRule, eventKey: string, ctx: FactContext): boolean {
  const by = rule.cancelledBy
  if (by === undefined) return false
  if (typeof by === 'string') return by === eventKey
  return by.event === eventKey && evaluateCondition(ctx, by.onlyWhen)
}

export async function cancelClocks(
  tx: Tx,
  input: ClockStepInput,
  pack: Pack,
  ctx: FactContext,
  signal: AbortSignal,
): Promise<void> {
  for (const event of input.emitted) {
    const onEvent = { ...ctx, moveOn: event.effectiveOn }
    for (const clock of await endableClocks(tx, input.ref)) {
      const rule = clockRuleOf(pack, clock)
      if (rule === null || !cancelledOn(rule, event.key, onEvent)) continue
      await tx
        .update(clocks)
        .set({ status: 'superseded', supersededReason: 'cancelled_by_event' })
        .where(eq(clocks.id, clock.id))
      await reportClockChange(tx, { clock, to: 'superseded', on: event.effectiveOn }, signal)
    }
  }
}

export async function satisfyClock(
  tx: Tx,
  pack: Pack,
  clock: ClockRow,
  ctx: FactContext,
  signal: AbortSignal,
): Promise<void> {
  const rule = clockRuleOf(pack, clock)
  if (rule === null) return
  const on = satisfiedOn(
    rule.satisfiedBy,
    eventsForClock(clock, ctx.events),
    clock.startedByEventSeq,
  )
  if (on === null) return
  await tx.update(clocks).set({ status: 'met', metOn: on }).where(eq(clocks.id, clock.id))
  await reportClockChange(tx, { clock, to: 'met', on }, signal)
}

function followUpKeys(lifecycle: Lifecycle): Set<string> {
  return new Set(
    lifecycle.transitions.flatMap((t) =>
      (t.effects ?? []).flatMap((e) =>
        e.type === 'start_follow_up' && typeof e.clock === 'string' ? [e.clock] : [],
      ),
    ),
  )
}

export async function stopClocks(
  tx: Tx,
  input: ClockStepInput,
  signal: AbortSignal,
): Promise<void> {
  const keep =
    input.keepsFollowUps === false
      ? new Set<string>()
      : new Set([
          ...followUpKeys(input.lifecycle),
          ...(input.entered === 'closed_approved' ? followUpRuleKeys() : []),
        ])
  const stopping = (await openClocks(tx, input.ref)).filter((c) => !keep.has(c.ruleKey))
  const ids = stopping.map((c) => c.id)
  if (ids.length === 0) return
  await tx
    .update(clocks)
    .set({ status: 'stopped' })
    .where(and(inArray(clocks.id, ids), inArray(clocks.status, [...OPEN])))
  const on = input.emitted.at(-1)?.effectiveOn
  if (on === undefined) return
  for (const clock of stopping) await reportClockChange(tx, { clock, to: 'stopped', on }, signal)
}
