import { describe, expect, it } from 'vitest'
import { computeDue } from '@/features/clocks/computeDue'
import { describeCounting } from '@/features/clocks/describeCounting'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import type { CountingPolicy } from '@/features/packs/schema'
import { xxHolidays } from '@/test/packs/xx/calendar'
import { XX_CLOSURES_COUNT } from '@/test/packs/xx/closureCounting'
import { XX_RECOMMEND_EARLIER } from '@/test/packs/xx/recommendEarlier'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate

const policy: CountingPolicy = {
  ...XX_RECOMMEND_EARLIER.counting,
  officeClosures: XX_CLOSURES_COUNT.counting.officeClosures,
}

function shortLeadInput() {
  const calendar = buildTownCalendar({ holidays: xxHolidays, counting: policy }, [
    { kind: 'one_off', closedOn: d('2027-03-10'), reason: 'Water main', removedOn: null },
  ])
  return {
    start: d('2027-03-12'),
    length: { unit: 'business_days' as const, value: 2 },
    direction: 'before' as const,
    clockType: 'notice_lead' as const,
    holidays: calendar.current,
    policy,
  }
}

describe('a short before-event lead whose last day lands on an office closure', () => {
  it('rolls the cutoff later and recommends the open day before the closure', () => {
    expect(computeDue(shortLeadInput())).toEqual({
      due: '2027-03-11',
      rolledFrom: '2027-03-10',
      recommendedBy: '2027-03-09',
    })
  })

  it('names the recommended day in the counting text', () => {
    const input = shortLeadInput()
    expect(describeCounting(input, computeDue(input))).toContain(
      'Chiban recommends acting by the business day before, 2027-03-09.',
    )
  })
})
