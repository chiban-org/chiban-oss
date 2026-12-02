import { describe, expect, it } from 'vitest'
import { computeDue } from '@/features/clocks/computeDue'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import type { CivilDate } from '@/types/civilDate'
import { kyLegalHolidays } from './holidays'
import { KY_PACK } from './index'

function kyRecordsDue(start: string): string {
  const calendar = buildTownCalendar(KY_PACK, [])
  return computeDue({
    start: start as CivilDate,
    length: { unit: 'business_days', value: 5 },
    direction: 'after',
    clockType: 'action_due',
    holidays: calendar.current,
    policy: KY_PACK.counting,
  }).due
}

describe('Kentucky counting', () => {
  it('counts KRS 2.110 days as legal holidays whether or not the office opens', () => {
    expect(kyLegalHolidays(2027).length).toBeGreaterThan(0)
    expect(KY_PACK.holidays(2027).every((h) => h.status === 'legal_holiday')).toBe(true)
  })

  it('answers a request received Friday 2026-11-06 by Monday 2026-11-16, skipping Veterans Day', () => {
    expect(kyRecordsDue('2026-11-06')).toBe('2026-11-16')
  })

  it('counts one-off closures only as a last day', () => {
    expect(KY_PACK.counting.officeClosures).toEqual({
      intermediate: 'count',
      citation: 'KRS 446.030(1)(a)',
    })
  })
})
