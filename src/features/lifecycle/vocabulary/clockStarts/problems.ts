import type { DbOrTx } from '@/db/client'
import type { ClockRow } from '@/features/clocks/adjustClock'
import { barredBy } from '@/features/lifecycle/clocks/limitation'
import { milestoneLines } from '@/features/lifecycle/clocks/milestoneLines'
import { payloadDate, payloadField } from '@/features/lifecycle/clocks/payloadLength'
import { timeOfDay } from '@/features/lifecycle/clocks/startMoment'
import type { FactClock } from '@/features/lifecycle/facts/types'
import { caseClockRules } from '@/features/lifecycle/runner/caseClockRules'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { emitsEvent, listEffectsOf } from '@/features/packs/schema/vocabulary/clockStartsIssues'
import { formatCivilDate } from '@/lib/formatDate'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import type { ProblemCopy, VocabularyMove, VocabularyProblem } from '../types'

type Payload = Readonly<Record<string, unknown>>

export const CLOCK_START_COPY: ProblemCopy = {
  line_malformed: 'Write each milestone on its own line as key | label | YYYY-MM-DD.',
  duplicate_key: 'Give each milestone its own key. One key is used twice.',
  milestone_before_move: 'A milestone is dated before this move.',
  stated_before_move: 'The stated date is before the date of this move.',
  time_malformed: 'Enter the time as HH:MM on a 24-hour clock.',
  limitation_ran_out: (due) => `The limitation period ran out on ${formatCivilDate(due)}.`,
}

function invalid(code: string): VocabularyProblem {
  return { code, as: 'payload_invalid' }
}

function before(day: CivilDate | null, on: CivilDate): boolean {
  return day !== null && compareCivil(day, on) === -1
}

function listProblems(t: LifecycleTransition, payload: Payload, on: CivilDate) {
  return listEffectsOf(t).flatMap(({ field }) => {
    const text = payloadField(payload, field)
    const parsed = milestoneLines(typeof text === 'string' ? text : '')
    if (!parsed.ok) return [invalid(parsed.error)]
    return parsed.value.some((m) => before(m.dueOn, on)) ? [invalid('milestone_before_move')] : []
  })
}

function clockRules(pack: Pack): ClockRule[] {
  return pack.rules.filter((r): r is ClockRule => r.kind === 'clock')
}

function startedBy(rules: readonly ClockRule[], t: LifecycleTransition): ClockRule[] {
  return rules.filter((r) => emitsEvent(t, r.startEvent))
}

async function timedRulesOf(
  tx: DbOrTx,
  pack: Pack,
  move: VocabularyMove,
  signal: AbortSignal,
): Promise<ClockRule[]> {
  const timed = startedBy(clockRules(pack), move.transition).filter((r) => r.startAt !== undefined)
  if (timed.length === 0) return []
  return startedBy(await caseClockRules(tx, move.case, pack, signal), move.transition)
}

function timeMalformed(rule: ClockRule, payload: Payload): boolean {
  if (rule.startAt === undefined) return false
  const value = payloadField(payload, rule.startAt.timeField)
  const blank = value === undefined || value === null || value === ''
  if (blank) return rule.length.unit === 'hours'
  return typeof value !== 'string' || timeOfDay(value) === null
}

function payloadProblems(
  pack: Pack,
  move: VocabularyMove,
  payload: Payload,
  timed: readonly ClockRule[],
) {
  const t = move.transition
  const stated = clockRules(pack).flatMap((r) =>
    r.length.unit === 'from_payload' && r.length.transition === t.key
      ? [payloadDate(payload, r.length.field)]
      : [],
  )
  return [
    ...listProblems(t, payload, move.effectiveOn),
    ...(stated.some((day) => before(day, move.effectiveOn)) ? [invalid('stated_before_move')] : []),
    ...(timed.some((r) => timeMalformed(r, payload)) ? [invalid('time_malformed')] : []),
  ]
}

function ruleOfClock(pack: Pack, clock: ClockRow): ClockRule | undefined {
  return clockRules(pack).find((r) => r.key === clock.ruleKey && r.version === clock.ruleVersion)
}

async function barProblems(tx: DbOrTx, pack: Pack, move: VocabularyMove) {
  const key = move.transition.key
  if (!clockRules(pack).some((r) => r.bars?.includes(key) === true)) return []
  const barring = (await clocksForCase(tx, move.case)).flatMap((c) => {
    const rule = ruleOfClock(pack, c)
    return rule?.bars?.includes(key) === true ? [{ clock: c, rule }] : []
  })
  const clocks: FactClock[] = barring.map(({ clock }) => ({
    ruleKey: clock.ruleKey,
    status: clock.status,
    currentDue: clock.currentDue as CivilDate | null,
  }))
  const barred = barredBy(
    clocks,
    barring.map(({ rule }) => rule),
    key,
    move.effectiveOn,
  )
  return barred === null
    ? []
    : [{ code: `limitation_ran_out:${barred.due}`, as: 'condition_unmet' as const }]
}

export async function clockStartProblems(
  tx: DbOrTx,
  move: VocabularyMove,
  signal: AbortSignal,
): Promise<VocabularyProblem[]> {
  const pack = loadPack()
  const payload =
    move.payload === null
      ? []
      : payloadProblems(pack, move, move.payload, await timedRulesOf(tx, pack, move, signal))
  return [...payload, ...(await barProblems(tx, pack, move))]
}
