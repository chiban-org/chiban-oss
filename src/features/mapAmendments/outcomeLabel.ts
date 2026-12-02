import type { Status } from '@/features/design/tokens'
import type { DecisionOutcome } from '@/features/packs/schema'

export type LegislativeBasis = 'legislative_action' | 'operation_of_law'

const BY_ACTION = new Map<DecisionOutcome, string>([
  ['approved', 'Adopted'],
  ['approved_with_conditions', 'Adopted with conditions'],
  ['denied', 'Denied'],
])

const BY_LAW = new Map<DecisionOutcome, string>([
  ['approved', 'Became final by operation of law: approved'],
  ['approved_with_conditions', 'Became final by operation of law: approved with conditions'],
  ['denied', 'Became final by operation of law: disapproved'],
])

export function legislativeOutcomeLabel(
  basis: LegislativeBasis,
  outcome: DecisionOutcome,
): { label: string; chip: Status } {
  const words = basis === 'legislative_action' ? BY_ACTION : BY_LAW
  return {
    label: words.get(outcome) ?? 'Decided',
    chip: outcome === 'denied' ? 'failed' : 'passed',
  }
}
