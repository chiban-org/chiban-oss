export const OTHER_CASE_FACTS = ['count', 'history', 'sum', 'registeredParty'] as const
export type OtherCaseFactName = (typeof OTHER_CASE_FACTS)[number]

export interface NamedFact {
  fact: OtherCaseFactName
}

export function isOtherCaseFact(value: unknown): value is NamedFact {
  if (typeof value !== 'object' || value === null) return false
  const fact = (value as { fact?: unknown }).fact
  return typeof fact === 'string' && (OTHER_CASE_FACTS as readonly string[]).includes(fact)
}

function visit(value: unknown, out: NamedFact[]): void {
  if (Array.isArray(value)) {
    for (const item of value) visit(item, out)
    return
  }
  if (typeof value !== 'object' || value === null) return
  if (isOtherCaseFact(value)) out.push(value)
  for (const inner of Object.values(value)) visit(inner, out)
}

export function otherCaseConditionsIn(data: unknown): NamedFact[] {
  const out: NamedFact[] = []
  visit(data, out)
  return out
}

const cache = new WeakMap<object, NamedFact[]>()

export function cachedOtherCaseConditions(manifest: object): NamedFact[] {
  const known = cache.get(manifest)
  if (known !== undefined) return known
  const found = otherCaseConditionsIn(manifest)
  cache.set(manifest, found)
  return found
}
