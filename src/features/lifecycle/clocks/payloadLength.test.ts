import { describe, expect, it } from 'vitest'
import { makeHolidayCalendar } from '@/features/clocks/holidayCalendar'
import { payloadDue, statedFromPayload } from '@/features/lifecycle/clocks/payloadLength'
import { XX_COUNTING, xxHolidays } from '@/test/packs/xx/calendar'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const xxCalendar = makeHolidayCalendar(xxHolidays)
const ceiling = { unit: 'business_days', value: 25 } as const
const LENGTH = {
  unit: 'from_payload',
  transition: 'state_production',
  field: 'produce_by',
  ceiling,
} as const

describe('payloadDue', () => {
  it('uses the stated date under the ceiling', () =>
    expect(payloadDue(d('2027-01-04'), d('2027-02-01'), ceiling, XX_COUNTING, xxCalendar)).toBe(
      '2027-02-01',
    ))
  it('caps a later stated date at the ceiling', () =>
    expect(payloadDue(d('2027-01-04'), d('2027-03-01'), ceiling, XX_COUNTING, xxCalendar)).toBe(
      '2027-02-08',
    ))
})

describe('statedFromPayload', () => {
  it('reads the named date field of the move', () =>
    expect(statedFromPayload(LENGTH, { produce_by: '2027-02-01' })).toBe('2027-02-01'))
  it('reads nothing from a missing or malformed field', () => {
    expect(statedFromPayload(LENGTH, {})).toBeNull()
    expect(statedFromPayload(LENGTH, { produce_by: 'soon' })).toBeNull()
  })
})
