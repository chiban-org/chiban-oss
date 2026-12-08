import { and, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import { createClock } from '@/features/clocks/createClock'
import { followUpRuleKeys } from '@/features/clocks/followUpKeys'
import type { DecisionFacts } from '@/features/clocks/startFacts'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clockStartFor } from '@/features/lifecycle/clocks/startDate'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import type { FactContext } from '@/features/lifecycle/facts/types'
import {
  heldClockRules,
  pausedClockIds,
  pauseStartedClock,
} from '@/features/lifecycle/holds/caseHolds'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import type { CaseEventRow } from '@/features/lifecycle/store/events'
import { loadPack, type Pack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { Lifecycle, StateCategory } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { caseClockRules } from './caseClockRules'
import { isTerminalCategory } from './categories'
import { eventsForClock, reportClockChange, reportClockStart } from './clockChange'
import { alreadyStarted, type HearingState, hearingStateOf, meetIfHeld } from './clockStartGuards'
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

async function openClocks(tx: Tx, ref: CaseRef): Promise<ClockRow[]> {
  return (await clocksForCase(tx, ref)).filter(
    (c) => c.status === 'running' || c.status === 'overdue',
  )
}

async function endableClocks(tx: Tx, ref: CaseRef): Promise<ClockRow[]> {
  const paused = await pausedClockIds(tx, ref)
  return (await clocksForCase(tx, ref)).filter(
    (c) => c.status === 'running' || c.status === 'overdue' || paused.has(c.id),
  )
}

function clockRuleOf(pack: Pack, clock: ClockRow): ClockRule | null {
  const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
  return rule.kind === 'clock' ? rule : null
}

function cancelledOn(rule: ClockRule, eventKey: string, ctx: FactContext): boolean {
  const by = rule.cancelledBy
  if (by === undefined) return false
  if (typeof by === 'string') return by === eventKey
  return by.event === eventKey && evaluateCondition(ctx, by.onlyWhen)
}

async function cancelClocks(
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

async function satisfyClock(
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

async function stopClocks(tx: Tx, input: ClockStepInput, signal: AbortSignal): Promise<void> {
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

function startsOn(
  rule: ClockRule,
  eventKey: string,
  ctx: FactContext,
  hearing: HearingState,
): boolean {
  if (rule.startEvent !== eventKey) return false
  if (rule.onlyIfHearingScheduled === true && !hearing.scheduled) return false
  return rule.onlyWhen === undefined || evaluateCondition(ctx, rule.onlyWhen)
}

interface StartOne {
  input: ClockStepInput
  pack: Pack
  ctx: FactContext
  rule: ClockRule
  event: CaseEventRow
  startDate: CivilDate
  startAt: Date | null
}

function statedDueOf(event: CaseEventRow): CivilDate | undefined {
  const stated = event.payload?.stated_due
  return typeof stated === 'string' ? (stated as CivilDate) : undefined
}

async function startOne(tx: Tx, start: StartOne, signal: AbortSignal): Promise<string> {
  const { input, pack, ctx, rule, event, startDate, startAt } = start
  const id = await createClock(
    tx,
    {
      owner: input.ref,
      rule,
      facts: ctx.facts,
      event: event.key,
      onDate: startDate,
      pack,
      startedByEventSeq: event.seq,
      factContext: { ...ctx, moveOn: event.effectiveOn },
      statedDue: statedDueOf(event),
      startAt,
      instanceKey: event.instanceKey ?? null,
    },
    signal,
  )
  const created = (await clocksForCase(tx, input.ref)).find((c) => c.id === id)
  await reportClockStart(tx, created, startDate, signal)
  if (
    created !== undefined &&
    !(await pauseStartedClock(tx, input.ref, { id, ruleKey: rule.key, startDate }))
  ) {
    await satisfyClock(tx, pack, created, ctx, signal)
  }
  return id
}

async function startClocks(
  tx: Tx,
  input: ClockStepInput,
  pack: Pack,
  ctx: FactContext,
  signal: AbortSignal,
): Promise<void> {
  const rules = await caseClockRules(tx, input.ref, pack, signal, input.lifecycle)
  const held = await heldClockRules(tx, input.ref)
  const hearing = await hearingStateOf(tx, input.ref, rules)
  const events = [...input.emitted].sort((a, b) => a.seq - b.seq)
  for (const event of events) {
    const onEvent = { ...ctx, moveOn: event.effectiveOn }
    for (const rule of rules) {
      if (!startsOn(rule, event.key, onEvent, hearing) || held.has(rule.key)) continue
      const { startDate, startAt } = await clockStartFor(tx, rule, event, ctx, signal)
      const open = await openClocks(tx, input.ref)
      if (await alreadyStarted(tx, { ref: input.ref, pack, open }, rule, startDate)) continue
      const id = await startOne(tx, { input, pack, ctx, rule, event, startDate, startAt }, signal)
      if (rule.onlyIfHearingScheduled === true) await meetIfHeld(tx, id, hearing)
    }
  }
}

export async function runClockStep(
  tx: Tx,
  input: ClockStepInput,
  signal: AbortSignal,
): Promise<void> {
  const pack = loadPack()
  const ctx = await loadFactContext(tx, input.ref, signal, input.decisionFacts, input.now)
  await cancelClocks(tx, input, pack, ctx, signal)
  for (const clock of await endableClocks(tx, input.ref)) {
    await satisfyClock(tx, pack, clock, ctx, signal)
  }
  if (input.entered !== null && isTerminalCategory(input.entered)) {
    await stopClocks(tx, input, signal)
  }
  await startClocks(tx, input, pack, ctx, signal)
}

export async function startRuleClock(
  tx: Tx,
  input: {
    ref: CaseRef
    ruleKey: string
    onDate: CivilDate
    startedByEventSeq: number
    decisionFacts: DecisionFacts
    now: Date
  },
  signal: AbortSignal,
): Promise<'started' | 'already_running' | 'not_bound'> {
  const pack = loadPack()
  const rule = (await caseClockRules(tx, input.ref, pack, signal)).find(
    (r) => r.key === input.ruleKey,
  )
  if (rule === undefined) return 'not_bound'
  const open = await openClocks(tx, input.ref)
  if ((await heldClockRules(tx, input.ref)).has(rule.key)) return 'already_running'
  if (await alreadyStarted(tx, { ref: input.ref, pack, open }, rule, input.onDate)) {
    return 'already_running'
  }
  const ctx = await loadFactContext(tx, input.ref, signal, input.decisionFacts, input.now)
  const id = await createClock(
    tx,
    {
      owner: input.ref,
      rule,
      facts: ctx.facts,
      event: rule.startEvent,
      onDate: input.onDate,
      pack,
      startedByEventSeq: input.startedByEventSeq,
      factContext: { ...ctx, moveOn: input.onDate },
    },
    signal,
  )
  const created = (await clocksForCase(tx, input.ref)).find((c) => c.id === id)
  await reportClockStart(tx, created, input.onDate, signal)
  await pauseStartedClock(tx, input.ref, { id, ruleKey: rule.key, startDate: input.onDate })
  return 'started'
}
