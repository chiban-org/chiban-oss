import { type CivilDate, daysBetween } from '@/types/civilDate'

export type RtkTimeliness =
  | { kind: 'running'; dueOn: CivilDate; daysRemaining: number }
  | { kind: 'due_today'; dueOn: CivilDate }
  | { kind: 'overdue'; dueOn: CivilDate; daysOverdue: number }
  | { kind: 'responded_on_time'; dueOn: CivilDate; respondedOn: CivilDate }
  | { kind: 'responded_late'; dueOn: CivilDate; respondedOn: CivilDate }
  | { kind: 'no_fixed_date'; targetDue: CivilDate | null }
  | { kind: 'responded_undated'; respondedOn: CivilDate }

export const RESPONDED_KINDS: readonly RtkTimeliness['kind'][] = [
  'responded_on_time',
  'responded_late',
  'responded_undated',
]

export function undatedTimeliness(
  targetDue: CivilDate | null,
  respondedOn: CivilDate | null,
): RtkTimeliness {
  return respondedOn === null
    ? { kind: 'no_fixed_date', targetDue }
    : { kind: 'responded_undated', respondedOn }
}

export function firstResponseTimeliness(
  dueOn: CivilDate,
  respondedOn: CivilDate | null,
  today: CivilDate,
): RtkTimeliness {
  if (respondedOn !== null) {
    const late = daysBetween(dueOn, respondedOn) > 0
    return { kind: late ? 'responded_late' : 'responded_on_time', dueOn, respondedOn }
  }
  const remaining = daysBetween(today, dueOn)
  if (remaining > 0) return { kind: 'running', dueOn, daysRemaining: remaining }
  if (remaining === 0) return { kind: 'due_today', dueOn }
  return { kind: 'overdue', dueOn, daysOverdue: -remaining }
}
