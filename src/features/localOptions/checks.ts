import type { ConfigIssue } from '@/features/config/kinds'
import type { LocalOption, LocalOptionsDeclaration } from '@/features/packs/schema'
import { conditionHolds, normaliseLocalOptions, optionOpen } from './evaluate'
import type { LocalOptionsBody } from './schema'

function optionIssue(option: LocalOption, value: unknown): string | null {
  if (option.kind === 'on_off') return typeof value === 'boolean' ? null : 'choose on or off'
  if (value === null) return option.none === null ? 'choose one of the choices' : null
  const offered = typeof value === 'string' && option.choices.some((choice) => choice.key === value)
  return offered ? null : 'not a choice this state allows'
}

function factIssues(
  facts: LocalOptionsBody['facts'],
  decl: LocalOptionsDeclaration,
): ConfigIssue[] {
  return decl.townFacts.flatMap((fact): ConfigIssue[] => {
    const value = facts[fact.key] ?? null
    if (value === null) return []
    const path = `facts.${fact.key}`
    if (fact.choices === undefined) {
      return typeof value === 'number' ? [] : [{ path, message: 'enter a whole number' }]
    }
    return typeof value === 'string' && fact.choices.some((c) => c.key === value)
      ? []
      : [{ path, message: 'not a choice this state allows' }]
  })
}

export function localOptionIssues(
  body: LocalOptionsBody,
  decl: LocalOptionsDeclaration,
): ConfigIssue[] {
  const { values, facts } = normaliseLocalOptions(body, decl)
  const issues: ConfigIssue[] = factIssues(facts, decl)
  const refused = new Set<string>()
  for (const option of decl.options) {
    const message = optionIssue(option, values[option.key])
    if (message === null) continue
    refused.add(option.key)
    issues.push({ path: `values.${option.key}`, message })
  }
  for (const constraint of decl.constraints) {
    const fact = facts[constraint.fact]
    if (typeof fact !== 'number' || fact <= constraint.above) continue
    if (refused.has(constraint.option) || values[constraint.option] === constraint.mustBe) continue
    refused.add(constraint.option)
    issues.push({ path: `values.${constraint.option}`, message: constraint.refusal })
  }
  for (const option of decl.options) {
    const requires = option.requires
    if (requires === undefined || refused.has(option.key)) continue
    if (!optionOpen(option, values[option.key] ?? null)) continue
    if (conditionHolds(requires, values, decl)) continue
    const parent = decl.options.find((candidate) => candidate.key === requires.option)
    issues.push({
      path: `values.${option.key}`,
      message: `turn on "${parent?.label ?? requires.option}" first`,
    })
  }
  return issues
}
