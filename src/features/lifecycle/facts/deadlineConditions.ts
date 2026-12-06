import type { FactCondition, OnlyWhen } from '@/features/packs/schema/factConditions'

export function mentionsDeadline(cond: FactCondition): boolean {
  if (cond.fact === 'clockDeadline') return true
  return cond.fact === 'atLeast' && cond.of.some(mentionsDeadline)
}

export function listOf(when: OnlyWhen | undefined): FactCondition[] {
  if (when === undefined) return []
  return Array.isArray(when) ? when : [when]
}

export function withoutDeadlines(when: OnlyWhen | undefined): FactCondition[] {
  return listOf(when).filter((c) => !mentionsDeadline(c))
}
