export function conditionsNamed<T extends { fact: string }>(value: unknown, fact: T['fact']): T[] {
  if (Array.isArray(value)) return value.flatMap((item) => conditionsNamed<T>(item, fact))
  if (typeof value !== 'object' || value === null) return []
  const record = value as Record<string, unknown>
  const inner = Object.values(record).flatMap((item) => conditionsNamed<T>(item, fact))
  return record.fact === fact ? [record as T, ...inner] : inner
}
