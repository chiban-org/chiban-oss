import type { FactCondition, PackRule } from '@/features/packs/schema'
import { clockFactConditions } from '@/features/packs/schema/clockFacts'
import type {
  LocalOption,
  LocalOptionCondition,
  LocalOptionConstraint,
} from '@/features/packs/schema/localOptions'
import type { PackManifest } from '@/features/packs/schema/manifest'

function duplicates(keys: string[]): string[] {
  const seen = new Set<string>()
  const repeated: string[] = []
  for (const key of keys) {
    if (seen.has(key) && !repeated.includes(key)) repeated.push(key)
    seen.add(key)
  }
  return repeated
}

function optionIssues(option: LocalOption, classificationKeys: Set<string>): string[] {
  const issues: string[] = []
  for (const key of option.gates.classifications) {
    if (!classificationKeys.has(key)) {
      issues.push(`local option ${option.key} gates unknown classification ${key}`)
    }
  }
  if (option.kind === 'choice') {
    const choiceKeys = new Set(option.choices.map((c) => c.key))
    if (option.choices.length === 0 && option.none === null) {
      issues.push(`local option ${option.key} has no choices and no none label`)
    } else if (option.default === null && option.none === null) {
      issues.push(`local option ${option.key} has a null default and no none label`)
    } else if (option.default !== null && !choiceKeys.has(option.default)) {
      issues.push(`local option ${option.key} default ${option.default} is not one of its choices`)
    }
  }
  return issues
}

function constraintIssues(
  constraint: LocalOptionConstraint,
  options: Map<string, LocalOption>,
  factKeys: Set<string>,
): string[] {
  const issues: string[] = []
  const option = options.get(constraint.option)
  if (!factKeys.has(constraint.fact)) {
    issues.push(`constraint on ${constraint.option} names unknown fact ${constraint.fact}`)
  }
  if (!option) {
    issues.push(`constraint names unknown option ${constraint.option}`)
    return issues
  }
  const wanted = String(constraint.mustBe)
  if (option.kind === 'on_off' && typeof constraint.mustBe !== 'boolean') {
    issues.push(`constraint on ${option.key} must be true or false, not ${wanted}`)
  }
  if (
    option.kind === 'choice' &&
    option.choices.length > 0 &&
    !(typeof constraint.mustBe === 'string' && option.choices.some((c) => c.key === wanted))
  ) {
    issues.push(`constraint on ${option.key} must name one of its choices, not ${wanted}`)
  }
  return issues
}

function conditionIssues(
  where: string,
  condition: LocalOptionCondition,
  options: Map<string, LocalOption>,
): string[] {
  const option = options.get(condition.option)
  if (!option) return [`${where} names unknown option ${condition.option}`]
  if ('is' in condition) {
    return option.kind === 'on_off'
      ? []
      : [`${where} uses is on ${option.kind} option ${option.key}`]
  }
  if (option.kind !== 'choice') return [`${where} uses in on ${option.kind} option ${option.key}`]
  const choiceKeys = new Set(option.choices.map((c) => c.key))
  return condition.in
    .filter((value) => !choiceKeys.has(value))
    .map((value) => `${where} value ${value} is not a choice of ${option.key}`)
}

type OptionFact = Extract<FactCondition, { fact: 'localOption' }>

export function localOptionFactIssues(
  owner: string,
  fact: OptionFact,
  options: ReadonlyMap<string, LocalOption>,
): string[] {
  const where = `${owner} localOption`
  const option = options.get(fact.option)
  if (!option) return [`${where} names unknown option ${fact.option}`]
  if (fact.is !== undefined) {
    const fits =
      option.kind === 'on_off' ? typeof fact.is === 'boolean' : typeof fact.is === 'string'
    if (!fits) return [`${where} on ${option.key} uses is ${String(fact.is)} of the wrong type`]
    if (option.kind === 'choice' && option.choices.length > 0) {
      const value = String(fact.is)
      return option.choices.some((c) => c.key === value)
        ? []
        : [`${where} value ${value} is not a choice of ${option.key}`]
    }
    return []
  }
  const values = fact.in ?? []
  if (option.kind !== 'choice') return [`${where} uses in on ${option.kind} option ${option.key}`]
  const choiceKeys = new Set(option.choices.map((c) => c.key))
  return values
    .filter((value) => !choiceKeys.has(value))
    .map((value) => `${where} value ${value} is not a choice of ${option.key}`)
}

function noticeIssues(rules: PackRule[], options: Map<string, LocalOption>): string[] {
  return rules.flatMap((rule) =>
    rule.kind === 'notice_requirement' && rule.appliesWhen !== undefined
      ? conditionIssues(`notice_requirement ${rule.key} appliesWhen`, rule.appliesWhen, options)
      : [],
  )
}

function clockIssues(rules: PackRule[], options: Map<string, LocalOption>): string[] {
  return rules.flatMap((rule) =>
    rule.kind === 'clock'
      ? clockFactConditions(rule).flatMap((c) =>
          c.fact === 'localOption' ? localOptionFactIssues(`clock ${rule.key}`, c, options) : [],
        )
      : [],
  )
}

function gateIssues(rules: PackRule[], options: Map<string, LocalOption>): string[] {
  return rules.flatMap((rule) =>
    rule.kind === 'gate' && rule.appliesWhen !== undefined
      ? conditionIssues(`gate ${rule.key} appliesWhen`, rule.appliesWhen, options)
      : [],
  )
}

function classificationIssues(
  classifications: PackManifest['classifications'],
  options: Map<string, LocalOption>,
): string[] {
  return classifications.flatMap((c) =>
    c.resubmissionBar === undefined
      ? []
      : conditionIssues(
          `classification ${c.key} resubmissionBar appliesWhen`,
          c.resubmissionBar.appliesWhen,
          options,
        ),
  )
}

export function localOptionManifestIssues(
  m: Pick<PackManifest, 'localOptions' | 'classifications' | 'rules'>,
): string[] {
  const { options, townFacts, constraints } = m.localOptions
  const classificationKeys = new Set(m.classifications.map((c) => c.key))
  const factKeys = new Set(townFacts.map((f) => f.key))
  const byKey = new Map(options.map((o) => [o.key, o]))
  return [
    ...duplicates(options.map((o) => o.key)).map((k) => `local option ${k} is declared twice`),
    ...duplicates(townFacts.map((f) => f.key)).map((k) => `town fact ${k} is declared twice`),
    ...options.flatMap((o) => optionIssues(o, classificationKeys)),
    ...constraints.flatMap((c) => constraintIssues(c, byKey, factKeys)),
    ...gateIssues(m.rules, byKey),
    ...clockIssues(m.rules, byKey),
    ...noticeIssues(m.rules, byKey),
    ...classificationIssues(m.classifications, byKey),
  ]
}
