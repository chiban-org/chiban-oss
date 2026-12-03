import { describe, expect, it } from 'vitest'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import { movedClock } from '@/features/officeClosures/movedClock'
import type { ClockRule } from '@/features/packs/schema'
import { clockRow } from '@/test/clockRow'
import { XX_COUNTING, xxHolidays } from '@/test/packs/xx/calendar'
import { XX_MA_CLOCKS } from '@/test/packs/xx/mapAmendmentRules'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const today = d('2027-03-01')

function calendarClosedOn(...days: string[]) {
  return buildTownCalendar(
    { holidays: xxHolidays, counting: XX_COUNTING },
    days.map((day) => ({
      kind: 'one_off' as const,
      closedOn: d(day),
      reason: 'Water main',
      removedOn: null,
    })),
  )
}

const closing = (day: string) => ({ before: calendarClosedOn(), after: calendarClosedOn(day) })

function courtWindow(): ClockRule {
  const rule = XX_MA_CLOCKS.find((r) => r.key === 'xx.appeal.map_court')
  if (rule === undefined) throw new Error('no court window')
  return rule
}

const withoutRelief = (): ClockRule => ({ ...courtWindow(), closureRelief: false })

function runningWindow(currentDue: string) {
  return clockRow({
    ruleKey: 'xx.appeal.map_court',
    startEvent: 'final_action_taken',
    startDate: '2027-02-08',
    lengthUnit: 'days',
    lengthValue: 30,
    computedDue: '2027-03-10',
    currentDue,
    status: 'running',
  })
}

describe('adding an office closure on the last day of a court window', () => {
  it('moves a window that keeps closure relief to the next open day', () => {
    expect(
      movedClock(runningWindow('2027-03-10'), courtWindow(), closing('2027-03-10'), today),
    ).toMatchObject({ computedDue: '2027-03-11', currentDue: '2027-03-11' })
  })

  it('leaves a window that turns closure relief off on its statutory last day', () => {
    expect(
      movedClock(runningWindow('2027-03-10'), withoutRelief(), closing('2027-03-10'), today),
    ).toBeNull()
  })

  it('leaves an adjusted last day of a window without closure relief where it is', () => {
    expect(
      movedClock(runningWindow('2027-03-17'), withoutRelief(), closing('2027-03-17'), today),
    ).toBeNull()
  })
})
