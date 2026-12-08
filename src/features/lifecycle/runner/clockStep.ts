import type { Tx } from '@/db/client'
import { createClock } from '@/features/clocks/createClock'
import type { DecisionFacts } from '@/features/clocks/startFacts'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { supersedeRestarted } from '@/features/lifecycle/clocks/restart'
import { clockStartFor } from '@/features/lifecycle/clocks/startDate'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import type { FactContext } from '@/features/lifecycle/facts/types'
import { heldClockRules, pauseStartedClock } from '@/features/lifecycle/holds/caseHolds'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import type { CaseEventRow } from '@/features/lifecycle/store/events'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { caseClockRules } from './caseClockRules'
import { isTerminalCategory } from './categories'
import { reportClockStart } from './clockChange'
import {
  type ClockStepInput,
  cancelClocks,
  endableClocks,
  openClocks,
  satisfyClock,
  stopClocks,
} from './clockPasses'
import { alreadyStarted, type HearingState, hearingStateOf, meetIfHeld } from './clockStartGuards'

export type { ClockStepInput }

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

interface StartPass {
  input: ClockStepInput
  pack: Pack
  ctx: FactContext
  hearing: HearingState
}

async function startRule(
  tx: Tx,
  pass: StartPass,
  start: { rule: ClockRule; event: CaseEventRow; restarting: boolean },
  signal: AbortSignal,
): Promise<void> {
  const { input, pack, ctx, hearing } = pass
  const { rule, event } = start
  const { startDate, startAt } = await clockStartFor(tx, rule, event, ctx, signal)
  const open = await openClocks(tx, input.ref)
  if (
    !start.restarting &&
    (await alreadyStarted(tx, { ref: input.ref, pack, open }, rule, startDate))
  ) {
    return
  }
  const id = await startOne(tx, { input, pack, ctx, rule, event, startDate, startAt }, signal)
  if (rule.onlyIfHearingScheduled === true) await meetIfHeld(tx, id, hearing)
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
    const restarted = await supersedeRestarted(tx, { ref: input.ref, pack }, event, signal)
    for (const rule of rules) {
      const restarting = restarted.has(rule.key)
      if (!restarting && (!startsOn(rule, event.key, onEvent, hearing) || held.has(rule.key))) {
        continue
      }
      await startRule(tx, { input, pack, ctx, hearing }, { rule, event, restarting }, signal)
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
