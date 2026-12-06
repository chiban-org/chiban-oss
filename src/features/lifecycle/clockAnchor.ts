import type { FactEvent } from '@/features/lifecycle/facts/types'
import type { ClockRule } from '@/features/packs/schema/rules'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export function anchoredStartDate(
  rule: Pick<ClockRule, 'anchorEvent'>,
  events: readonly FactEvent[],
  eventDate: CivilDate,
): CivilDate {
  if (rule.anchorEvent === undefined) return eventDate
  const dates = events.filter((e) => e.key === rule.anchorEvent).map((e) => e.effectiveOn)
  return dates.reduce<CivilDate>(
    (best, d) => (compareCivil(d, best) === 1 ? d : best),
    dates[0] ?? eventDate,
  )
}

export function clockLetterLine(
  rule: Pick<ClockRule, 'letterText'>,
  which: 'open' | 'lapsed',
  due: string,
): string | null {
  const text = rule.letterText?.[which]
  return text === undefined ? null : text.replaceAll('{due}', due)
}
