import { AppError, ErrorIds } from '@/constants/errorIds'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { vocabularyEvaluateFact } from '@/features/lifecycle/vocabulary'
import type { FactCondition, OnlyWhen } from '@/features/packs/schema/factConditions'
import { isVocabularyFact } from '@/features/packs/schema/vocabulary'
import { addDays, compareCivil } from '@/types/civilDate'
import { caseFactHolds, isCaseFact } from './caseFactHolds'
import type { CaseFactContext } from './caseFacts'
import { clockDeadlineHolds, clocksOpenHolds } from './clockFacts'
import { holdHolds } from './holdFact'
import { legacyFactMatches } from './legacyFacts'
import { caseLinkedHolds } from './linkMatch'
import type { FactClock, FactContext } from './types'

export function factContextOf(facts: ProjectFacts): FactContext {
  return {
    facts,
    events: [],
    clocks: [],
    switches: {},
    today: null,
    moveOn: null,
    links: [],
    holds: [],
  }
}

function clockHolds(clock: FactClock, status: 'running' | 'met' | 'elapsed', ctx: FactContext) {
  if (status === 'running') return clock.status === 'running' || clock.status === 'overdue'
  if (status === 'met') return clock.status === 'met'
  if (clock.status === 'overdue' || clock.status === 'lapsed') return true
  return (
    clock.status === 'running' &&
    ctx.today !== null &&
    clock.currentDue !== null &&
    compareCivil(clock.currentDue, ctx.today) === -1
  )
}

function eventDateHolds(
  ctx: FactContext,
  when: Extract<FactCondition, { fact: 'eventDate' }>,
): boolean {
  const reference = ctx.moveOn ?? ctx.today
  if (reference === null) return false
  const dates = ctx.events.filter((e) => e.key === when.event).map((e) => e.effectiveOn)
  const latest = dates.reduce<(typeof dates)[number] | null>(
    (best, d) => (best === null || compareCivil(d, best) === 1 ? d : best),
    null,
  )
  if (latest === null) return false
  const limit = addDays(reference, -when.onOrBefore.daysBeforeTransition)
  return compareCivil(latest, limit) <= 0
}

function unansweredFact(when: FactCondition): never {
  throw new AppError(ErrorIds.PACK_INVALID, 'No vocabulary module answers this fact', {
    fact: when.fact,
  })
}

function conditionHolds(ctx: CaseFactContext, when: FactCondition): boolean {
  if (when.fact === 'event') return ctx.events.some((e) => e.key === when.event) === when.occurred
  if (when.fact === 'clock') {
    const latest = ctx.clocks.filter((c) => c.ruleKey === when.clock).at(-1)
    return latest !== undefined && clockHolds(latest, when.status, ctx)
  }
  if (when.fact === 'eventDate') return eventDateHolds(ctx, when)
  if (when.fact === 'switch') return (ctx.switches[when.key] ?? false) === when.is
  if (when.fact === 'atLeast') {
    return when.of.filter((c) => conditionHolds(ctx, c)).length >= when.n
  }
  if (when.fact === 'linked') return caseLinkedHolds(ctx, when, evaluateCondition)
  if (when.fact === 'hold') return holdHolds(ctx, when)
  if (when.fact === 'clockDeadline') return clockDeadlineHolds(ctx, when)
  if (when.fact === 'clocksOpen') return clocksOpenHolds(ctx, when)
  const vocabulary = vocabularyEvaluateFact(ctx, when)
  if (vocabulary !== undefined) return vocabulary
  if (isVocabularyFact(when)) return unansweredFact(when)
  if (isCaseFact(when)) return caseFactHolds(ctx, when)
  return legacyFactMatches(when, ctx.facts)
}

export function evaluateCondition(ctx: CaseFactContext, cond: OnlyWhen): boolean {
  const list = Array.isArray(cond) ? cond : [cond]
  return list.every((c) => conditionHolds(ctx, c))
}

export { loadFactContext } from './loadContext'
