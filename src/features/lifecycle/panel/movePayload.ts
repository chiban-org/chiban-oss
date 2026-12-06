import type { FormField } from '@/features/forms/formSchema'

function coerced(field: FormField | undefined, value: unknown): unknown {
  if (field?.type === 'integer' && typeof value === 'string') return Number(value)
  if (field?.type === 'checkbox') return value === true || value === 'true' || value === 'on'
  return typeof value === 'string' ? value.trim() : value
}

export function payloadOf(
  fields: readonly FormField[],
  values: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, raw] of Object.entries(values)) {
    if (raw === '' || raw === null || raw === undefined) continue
    out[key] = coerced(
      fields.find((f) => f.key === key),
      raw,
    )
  }
  return out
}
