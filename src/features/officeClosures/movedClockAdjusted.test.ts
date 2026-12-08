import { describe, expect, it } from 'vitest'
import type { ClockRow } from '@/features/clocks/adjustClock'
import { requireDue } from '@/features/clocks/clockDue'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import { movedClock } from '@/features/officeClosures/movedClock'
import { nhClockRule, nhClosing, zbaRehearingRow } from '@/test/clockRow'
import { XX_COUNTING, xxHolidays } from '@/test/packs/xx/calendar'
import type { CivilDate } from '@/types/civilDate'

const zbaRehearing = nhClockRule('nh.appeal.zba_rehearing')
const today = '2027-01-20' as CivilDate

function dueAfterClosures(start: ClockRow, days: string[]): string {
  let clock = start
  const closed: string[] = []
  for (const day of days) {
    const move = movedClock(clock, zbaRehearing, nhClosing([day], closed), today)
    if (move !== null) clock = { ...clock, ...move }
    closed.push(day)
  }
  return requireDue(clock)
}

function inBothOrders(start: ClockRow, first: string, second: string): string[] {
  return [dueAfterClosures(start, [first, second]), dueAfterClosures(start, [second, first])]
}

describe('movedClock on a staff-adjusted due', () => {
  it('gives the same due whichever order the base-day and adjusted-day closures are entered in', () => {
    const clock = zbaRehearingRow('2027-02-05', '2027-02-12')
    expect(inBothOrders(clock, '2027-02-12', '2027-02-05')).toEqual(['2027-02-16', '2027-02-16'])
  })

  it('takes the moved base due when it passes the adjusted due, in either order', () => {
    const clock = zbaRehearingRow('2027-02-05', '2027-02-06')
    expect(inBothOrders(clock, '2027-02-05', '2027-02-08')).toEqual(['2027-02-09', '2027-02-09'])
  })

  it('keeps an adjusted due the moved base due does not reach', () => {
    const clock = zbaRehearingRow('2027-02-05', '2027-02-12')
    expect(movedClock(clock, zbaRehearing, nhClosing(['2027-02-05']), today)).toMatchObject({
      computedDue: '2027-02-08',
      currentDue: '2027-02-12',
    })
  })

  it('leaves an adjusted Saturday due alone when the closure is on an unrelated day', () => {
    const clock = zbaRehearingRow('2027-02-05', '2027-02-13')
    expect(movedClock(clock, zbaRehearing, nhClosing(['2027-08-10']), today)).toBe(null)
  })

  it('rolls an adjusted due on an optional holiday the town now observes', () => {
    const xx = { holidays: xxHolidays, counting: XX_COUNTING }
    const calendars = {
      before: buildTownCalendar(xx, []),
      after: buildTownCalendar(xx, [
        { kind: 'observed_holiday', holidayKey: 'lantern_day', removedOn: null },
      ]),
    }
    const clock = zbaRehearingRow('2027-02-05', '2027-10-14')
    expect(movedClock(clock, zbaRehearing, calendars, today)).toMatchObject({
      computedDue: '2027-02-05',
      currentDue: '2027-10-15',
    })
  })
})
