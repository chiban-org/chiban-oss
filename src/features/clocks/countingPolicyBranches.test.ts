import { describe, expect, it } from 'vitest'
import { computeDue } from '@/features/clocks/computeDue'
import { makeHolidayCalendar } from '@/features/clocks/holidayCalendar'
import { packById } from '@/features/packs/registry'
import { XX_COUNTING, xxHolidays } from '@/test/packs/xx/calendar'
import type { CivilDate } from '@/types/civilDate'

const holidays = makeHolidayCalendar(xxHolidays)
const nh = packById('nh').counting
const d = (s: string) => s as CivilDate
const days = (value: number) => ({ unit: 'days' as const, value })

describe('counting policy branches', () => {
  it('every after-direction period rolls under every_after_period', () => {
    const input = {
      start: d('2027-02-01'),
      length: days(30),
      direction: 'after',
      clockType: 'action_due',
      holidays,
    } as const
    expect(computeDue({ ...input, policy: XX_COUNTING })).toEqual({
      due: '2027-03-04',
      rolledFrom: '2027-03-03',
    })
    expect(computeDue({ ...input, policy: nh })).toEqual({ due: '2027-03-03', rolledFrom: null })
  })

  it('a before-direction period on a closed day moves earlier under earlier', () => {
    const lead = (start: string) =>
      computeDue({
        start: d(start),
        length: days(10),
        direction: 'before',
        clockType: 'notice_lead',
        holidays,
        policy: XX_COUNTING,
      })
    expect(lead('2027-03-13')).toEqual({ due: '2027-03-02', rolledFrom: '2027-03-03' })
    expect(lead('2027-03-16')).toEqual({ due: '2027-03-05', rolledFrom: '2027-03-06' })
  })

  it('a before-direction period on a closed day moves later under later', () => {
    expect(
      computeDue({
        start: d('2027-03-13'),
        length: days(10),
        direction: 'before',
        clockType: 'notice_lead',
        holidays,
        policy: {
          ...XX_COUNTING,
          beforeDirection: { move: 'later', citation: 'Vellmora Calendar Act 4' },
        },
      }),
    ).toEqual({ due: '2027-03-04', rolledFrom: '2027-03-03' })
  })

  it('a period under the short-period limit skips closed days', () => {
    expect(
      computeDue({
        start: d('2027-02-26'),
        length: days(5),
        direction: 'after',
        clockType: 'action_due',
        holidays,
        policy: XX_COUNTING,
      }),
    ).toEqual({ due: '2027-03-08', rolledFrom: null })
  })

  it('a period at the short-period limit counts calendar days', () => {
    expect(
      computeDue({
        start: d('2027-02-24'),
        length: days(7),
        direction: 'after',
        clockType: 'action_due',
        holidays,
        policy: XX_COUNTING,
      }),
    ).toEqual({ due: '2027-03-04', rolledFrom: '2027-03-03' })
  })

  it('nothing rolls under none', () => {
    expect(
      computeDue({
        start: d('2027-03-04'),
        length: days(30),
        direction: 'after',
        clockType: 'filing_window',
        holidays,
        policy: {
          ...XX_COUNTING,
          rollForward: { scope: 'none', citation: 'Vellmora Calendar Act 7' },
        },
      }),
    ).toEqual({ due: '2027-04-03', rolledFrom: null })
  })
})

describe('before-direction short periods', () => {
  it('count business days backwards past closed days', () => {
    expect(
      computeDue({
        start: d('2027-03-08'),
        length: days(3),
        direction: 'before',
        clockType: 'notice_lead',
        holidays,
        policy: XX_COUNTING,
      }),
    ).toEqual({ due: '2027-03-02', rolledFrom: null })
  })
})
