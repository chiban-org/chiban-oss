import type { CaseRef } from '@/features/lifecycle/caseRef'
import { withApplicationAliases } from '@/features/lifecycle/events/applicationEvents'
import type { Lifecycle, ReservedEvent, StateCategory } from '@/features/packs/schema/lifecycle'

const DECIDING: readonly StateCategory[] = ['decided', 'closed_approved', 'closed_denied']

export function reservedEventsFor(from: StateCategory | null, to: StateCategory): ReservedEvent[] {
  if (from === null) return []
  const events: ReservedEvent[] = []
  if (from === 'intake' && to !== 'intake') events.push('completed')
  if (DECIDING.includes(to) && !DECIDING.includes(from)) events.push('decided')
  if (to === 'active' && from !== 'active') events.push('issued')
  return events
}

export function withAliases(
  ref: CaseRef,
  lifecycle: Lifecycle,
  reserved: readonly string[],
): string[] {
  const servesApplications = lifecycle.transitions.some((t) => t.purpose !== undefined)
  return ref.kind === 'application' && servesApplications
    ? withApplicationAliases(reserved)
    : [...reserved]
}
