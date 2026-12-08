import type { TownFact } from '@/features/packs/schema/localOptions'
import { conditionsNamed } from './conditionsNamed'

export interface TownFactCondition {
  fact: 'townFact'
  key: string
  in: string[]
}

function conditionIssues(cond: TownFactCondition, declared: readonly TownFact[]): string[] {
  const fact = declared.find((f) => f.key === cond.key)
  if (fact?.choices === undefined) {
    return [`A condition names town fact ${cond.key}, which the pack does not declare with values.`]
  }
  const values = new Set(fact.choices.map((c) => c.key))
  return cond.in
    .filter((v) => !values.has(v))
    .map(
      (v) =>
        `A condition names value ${v} of town fact ${cond.key}, which the fact does not declare.`,
    )
}

export function townFactIssues(m: { localOptions: { townFacts: readonly TownFact[] } }): string[] {
  const conditions = conditionsNamed<TownFactCondition>(m, 'townFact')
  return [...new Set(conditions.flatMap((c) => conditionIssues(c, m.localOptions.townFacts)))]
}

export function townFactText(cond: TownFactCondition): string {
  return `the town fact ${cond.key} is ${cond.in.join(' or ')}`
}
