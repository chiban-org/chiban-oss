import { evaluateCondition } from '@/features/forms/condition'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { defaultOptionValues } from '@/features/localOptions/evaluate'
import { loadPack } from '@/features/packs/loadPack'
import type { LocalOptionValue } from '@/features/packs/schema'
import type { LegacyFactCondition } from '@/features/packs/schema/factConditions'

type LocalOptionFact = Extract<LegacyFactCondition, { fact: 'localOption' }>

function optionValueOf(option: string, facts: ProjectFacts): LocalOptionValue {
  if (facts.localOptions !== undefined && Object.hasOwn(facts.localOptions, option)) {
    return facts.localOptions[option] ?? null
  }
  return defaultOptionValues(loadPack().localOptions)[option] ?? null
}

function localOptionMatches(when: LocalOptionFact, facts: ProjectFacts): boolean {
  const value = optionValueOf(when.option, facts)
  if (when.is !== undefined) return value === when.is
  return typeof value === 'string' && (when.in ?? []).includes(value)
}

export function legacyFactMatches(when: LegacyFactCondition, facts: ProjectFacts): boolean {
  if (when.fact === 'classification') {
    return facts.classification !== null && when.in.includes(facts.classification)
  }
  if (when.fact === 'determination') return (facts.determinations?.[when.key] ?? false) === when.is
  if (when.fact === 'decisionFiledLate') return facts.decisionFiledLate === when.is
  if (when.fact === 'outcome') return facts.outcome !== undefined && when.in.includes(facts.outcome)
  if (when.fact === 'significantDecision') return (facts.significantDecision ?? false) === when.is
  if (when.fact === 'finalReviewBoard') {
    return facts.finalReviewBoard !== undefined && when.in.includes(facts.finalReviewBoard)
  }
  if (when.fact === 'localOption') return localOptionMatches(when, facts)
  if (when.fact === 'restrictionImposed') return (facts.restrictionImposed ?? false) === when.is
  return evaluateCondition(
    { field: 'dwellingUnits', op: 'gt', value: when.gt },
    { dwellingUnits: facts.dwellingUnits ?? 0 },
  )
}
