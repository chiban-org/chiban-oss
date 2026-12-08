import type { Tx } from '@/db/client'
import { createClock } from '@/features/clocks/createClock'
import type { DecisionFacts } from '@/features/clocks/startFacts'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { emitDerivedEvents } from '@/features/lifecycle/clocks/derivedEventStep'
import { loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { heldClockRules, pauseStartedClock } from '@/features/lifecycle/holds/caseHolds'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import { caseClockRules } from './caseClockRules'
import { reportClockStart } from './clockChange'
import { type ClockStepInput, openClocks } from './clockPasses'
import { alreadyStarted } from './clockStartGuards'
import { runClockPasses } from './clockStepCore'

export type { ClockStepInput }

export async function runClockStep(
  tx: Tx,
  input: ClockStepInput,
  signal: AbortSignal,
): Promise<void> {
  const { today } = await runClockPasses(tx, input, signal)
  if (today !== null) await emitDerivedEvents(tx, input.ref, today, signal)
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
