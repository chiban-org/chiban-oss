import { stepBusinessDays } from '@/features/clocks/computeDue'
import type { HolidayCalendar } from '@/features/clocks/holidayCalendar'
import type { FactEvent } from '@/features/lifecycle/facts/types'
import type { BoardKind, CountingPolicy } from '@/features/packs/schema'
import type { DerivedEvent, DerivedTerm } from '@/features/packs/schema/vocabulary/clockEvents'
import { addDays, type CivilDate, compareCivil } from '@/types/civilDate'
import { derivedTerms } from './derivedIssues'

export interface DerivedMeeting {
  date: CivilDate
  kind: 'regular' | 'special'
  status: 'scheduled' | 'cancelled'
  boardKind: BoardKind
}

export interface DerivedInputs {
  events: readonly FactEvent[]
  meetings: readonly DerivedMeeting[]
  counting: CountingPolicy
  holidays: HolidayCalendar
}

function firstOccurrence(events: readonly FactEvent[], key: string): CivilDate | null {
  const found = events.filter((e) => e.key === key).sort((a, b) => a.seq - b.seq)[0]
  return found?.effectiveOn ?? null
}

function offsetDate(
  start: CivilDate,
  term: Extract<DerivedTerm, { event: string }>,
  inputs: DerivedInputs,
) {
  const offset = term.offset
  if (offset === undefined) return start
  if (offset.unit === 'days') return addDays(start, offset.value)
  return stepBusinessDays(start, offset.value, 1, inputs.holidays, inputs.counting)
}

function nextMeetingAfter(
  inputs: DerivedInputs,
  boardKind: BoardKind,
  after: CivilDate,
): CivilDate | null {
  const dates = inputs.meetings
    .filter((m) => m.boardKind === boardKind && m.kind === 'regular' && m.status === 'scheduled')
    .map((m) => m.date)
    .filter((date) => compareCivil(date, after) > 0)
    .sort(compareCivil)
  return dates[0] ?? null
}

function termDate(term: DerivedTerm, inputs: DerivedInputs): CivilDate | null {
  if ('event' in term) {
    const on = firstOccurrence(inputs.events, term.event)
    return on === null ? null : offsetDate(on, term, inputs)
  }
  const { boardKind, after } = term.nextRegularMeeting
  const on = firstOccurrence(inputs.events, after)
  return on === null ? null : nextMeetingAfter(inputs, boardKind, on)
}

export function derivedEventDate(
  derived: DerivedEvent,
  inputs: DerivedInputs,
  today: CivilDate,
): CivilDate | null {
  const dates = derivedTerms(derived).map((t) => termDate(t, inputs))
  const known = dates.filter((d): d is CivilDate => d !== null).sort(compareCivil)
  const earliest = 'earliestOf' in derived
  if (known.length === 0 || (!earliest && known.length < dates.length)) return null
  const date = (earliest ? known[0] : known.at(-1)) as CivilDate
  return compareCivil(date, today) <= 0 ? date : null
}
