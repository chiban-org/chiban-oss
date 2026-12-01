import type {
  GateableProvisionKind,
  LocalOption,
  LocalOptionCondition,
  LocalOptionsDeclaration,
  LocalOptionValue,
  LocalOptionValues,
} from '@/features/packs/schema'
import type { LocalOptionsBody } from './schema'

export function defaultOptionValues(
  decl: LocalOptionsDeclaration,
): Record<string, LocalOptionValue> {
  return Object.fromEntries(decl.options.map((option) => [option.key, option.default]))
}

export function defaultLocalOptionsBody(decl: LocalOptionsDeclaration): LocalOptionsBody {
  return {
    key: 'default',
    values: defaultOptionValues(decl),
    facts: Object.fromEntries(decl.townFacts.map((fact) => [fact.key, null])),
  }
}

export function normaliseLocalOptions(
  body: LocalOptionsBody,
  decl: LocalOptionsDeclaration,
): LocalOptionsBody {
  const values = defaultOptionValues(decl)
  for (const key of Object.keys(values)) {
    if (Object.hasOwn(body.values, key)) values[key] = body.values[key] ?? null
  }
  const facts = Object.fromEntries(
    decl.townFacts.map((fact) => [
      fact.key,
      Object.hasOwn(body.facts, fact.key) ? (body.facts[fact.key] ?? null) : null,
    ]),
  )
  return { key: 'default', values, facts }
}

export function optionOpen(option: LocalOption, value: LocalOptionValue): boolean {
  return option.kind === 'on_off' ? value === true : typeof value === 'string'
}

function valueOf(option: LocalOption, values: LocalOptionValues): LocalOptionValue {
  return Object.hasOwn(values, option.key) ? (values[option.key] ?? null) : option.default
}

function optionOpenUnder(option: LocalOption, values: LocalOptionValues): boolean {
  return optionOpen(option, valueOf(option, values))
}

export function conditionHolds(
  condition: LocalOptionCondition,
  values: LocalOptionValues,
  decl: LocalOptionsDeclaration,
): boolean {
  const option = decl.options.find((candidate) => candidate.key === condition.option)
  if (!option) return false
  const value = valueOf(option, values)
  if ('is' in condition) return value === condition.is
  return typeof value === 'string' && condition.in.includes(value)
}

export function classificationOpen(
  classification: string | undefined,
  values: LocalOptionValues,
  decl: LocalOptionsDeclaration,
): boolean {
  if (classification === undefined) return true
  return decl.options
    .filter((option) => option.gates.classifications.includes(classification))
    .every((option) => optionOpenUnder(option, values))
}

export function provisionKindOpen(
  kind: GateableProvisionKind,
  values: LocalOptionValues,
  decl: LocalOptionsDeclaration,
): boolean {
  return decl.options
    .filter((option) => option.gates.provisionKinds.includes(kind))
    .every((option) => optionOpenUnder(option, values))
}
