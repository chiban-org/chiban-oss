import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { computeDue } from '@/features/clocks/computeDue'
import { packTownCalendar } from '@/features/packs/holidays'
import { setActivePackForTest } from '@/features/packs/registry'
import { XX_PACK } from '@/test/packs/xx'
import type { CivilDate } from '@/types/civilDate'

beforeAll(() => {
  setActivePackForTest(XX_PACK)
})
afterAll(() => {
  setActivePackForTest(null)
})

const d = (s: string) => s as CivilDate

function input(continuous: boolean, value: number) {
  const calendar = packTownCalendar()
  return {
    start: d('2027-04-18'),
    length: { unit: 'days' as const, value },
    direction: 'before' as const,
    clockType: 'notice_lead' as const,
    holidays: calendar.current,
    policy: calendar.policy,
    ...(continuous ? { continuous: true as const } : {}),
  }
}

describe('continuous counting', () => {
  it('counts a continuous 14-day lead on every calendar day and never rolls', () => {
    expect(computeDue(input(true, 14))).toEqual({ due: '2027-04-04', rolledFrom: null })
  })

  it('counts a continuous short period on calendar days too', () => {
    expect(computeDue(input(true, 5))).toEqual({ due: '2027-04-13', rolledFrom: null })
  })

  it('rolls the same lead earlier when it is not continuous', () => {
    expect(computeDue(input(false, 14))).toEqual({ due: '2027-04-02', rolledFrom: '2027-04-04' })
  })
})
