import type { ReservedEvent, StateCategory } from '@/features/packs/schema/lifecycle'

const DECIDING: readonly StateCategory[] = ['decided', 'closed_approved', 'closed_denied']

export function reservedEventsFor(from: StateCategory | null, to: StateCategory): ReservedEvent[] {
  if (from === null) return []
  const events: ReservedEvent[] = []
  if (from === 'intake' && to !== 'intake') events.push('completed')
  if (DECIDING.includes(to) && !DECIDING.includes(from)) events.push('decided')
  if (to === 'active' && from !== 'active') events.push('issued')
  return events
}
