import type { Tx } from '@/db/client'
import type { ClockRow } from '@/features/clocks/adjustClock'
import { createClock } from '@/features/clocks/createClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { supersedeRestarted } from '@/features/lifecycle/clocks/restart'
import { clockStartFor } from '@/features/lifecycle/clocks/startDate'
import { evaluateCondition } from '@/features/lifecycle/facts/evaluate'
import type { FactContext } from '@/features/lifecycle/facts/types'
import { pausedClockIds, pauseStartedClock } from '@/features/lifecycle/holds/caseHolds'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import type { CaseEventRow } from '@/features/lifecycle/store/events'
import type { Pack } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { caseClockRules } from './caseClockRules'
import { reportClockStart } from './clockChange'
import { type ClockStepInput, openClocks, satisfyClock } from './clockPasses'
import { alreadyStarted, type HearingState, hearingStateOf, meetIfHeld } from './clockStartGuards'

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
  const timing = start.restarting ? { ...rule, anchorEvent: undefined } : rule
  const { startDate, startAt } = await clockStartFor(tx, timing, event, ctx, signal)
  const open = await openClocks(tx, input.ref)
  if (
    !start.restarting &&
    (await alreadyStarted(
      tx,
      { ref: input.ref, pack, open },
      rule,
      startDate,
      event.instanceKey ?? undefined,
    ))
  ) {
    return
  }
  const id = await startOne(tx, { input, pack, ctx, rule, event, startDate, startAt }, signal)
  if (rule.onlyIfHearingScheduled === true) await meetIfHeld(tx, id, hearing)
}

async function heldClocks(tx: Tx, ref: CaseRef): Promise<ClockRow[]> {
  const paused = await pausedClockIds(tx, ref)
  return (await clocksForCase(tx, ref)).filter((c) => paused.has(c.id))
}

function heldFor(held: readonly ClockRow[], rule: ClockRule, event: CaseEventRow): boolean {
  const key = event.instanceKey ?? null
  return held.some(
    (c) => c.ruleKey === rule.key && (key === null || (c.instanceKey ?? null) === key),
  )
}

export async function startClocks(
  tx: Tx,
  input: ClockStepInput,
  pack: Pack,
  ctx: FactContext,
  signal: AbortSignal,
): Promise<void> {
  const rules = await caseClockRules(tx, input.ref, pack, signal, input.lifecycle)
  const held = await heldClocks(tx, input.ref)
  const hearing = await hearingStateOf(tx, input.ref, rules)
  const events = [...input.emitted].sort((a, b) => a.seq - b.seq)
  for (const event of events) {
    const onEvent = { ...ctx, moveOn: event.effectiveOn }
    const pass = { input, pack, ctx, hearing }
    for (const clock of await supersedeRestarted(tx, { ref: input.ref, pack }, event, signal)) {
      const rule = rules.find((r) => r.key === clock.ruleKey)
      const instance = { ...event, instanceKey: clock.instanceKey }
      if (rule !== undefined) {
        await startRule(tx, pass, { rule, event: instance, restarting: true }, signal)
      }
    }
    for (const rule of rules) {
      if (!startsOn(rule, event.key, onEvent, hearing) || heldFor(held, rule, event)) continue
      await startRule(tx, pass, { rule, event, restarting: false }, signal)
    }
  }
}
