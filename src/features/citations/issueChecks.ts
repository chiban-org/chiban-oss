import type { CitationRow } from '@/db/schema'
import type { CitationRule } from '@/features/packs/schema'

export type CitationService =
  | { method: 'personal' }
  | { method: 'adult_on_premises'; violatorAbsent: true }
  | { method: 'first_class_mail' }
  | { method: 'posting'; attempts: string }

export function serviceProblem(
  rule: CitationRule,
  service: CitationService,
): 'method_not_allowed' | 'service_facts_missing' | null {
  if (!rule.serviceMethods.includes(service.method)) return 'method_not_allowed'
  if (service.method === 'adult_on_premises' && !(service.violatorAbsent as boolean)) {
    return 'service_facts_missing'
  }
  if (service.method === 'posting' && service.attempts.trim() === '') {
    return 'service_facts_missing'
  }
  return null
}

export function payableFineCents(
  c: Pick<CitationRow, 'fineCents' | 'uncontestedFineCents'>,
): number {
  return c.uncontestedFineCents ?? c.fineCents ?? 0
}

export function maximumFineCents(c: Pick<CitationRow, 'fineCents' | 'contestedMaxCents'>): number {
  return c.contestedMaxCents ?? c.fineCents ?? 0
}
