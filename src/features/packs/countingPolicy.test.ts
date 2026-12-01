import { describe, expect, it } from 'vitest'
import { packHolidayCalendar } from '@/features/packs/holidays'
import { packById, withPackForTest } from '@/features/packs/registry'
import { XX_PACK } from '@/test/packs/xx'
import type { CivilDate } from '@/types/civilDate'

describe('pack counting policy and holiday status', () => {
  it('New Hampshire counts per RSA 21:35 and rolls only filing windows', () => {
    expect(packById('nh').counting).toEqual({
      dayCounting: { citation: 'RSA 21:35 I' },
      businessDays: { citation: 'RSA 21:35 II' },
      rollForward: { scope: 'after_filing_windows', citation: 'RSA 21:35 II' },
      beforeDirection: { move: 'stay', citation: 'RSA 21:35 I' },
      shortPeriod: { underDays: null, citation: 'RSA 21:35 I' },
    })
  })

  it('Maine cites M.R. Civ. P. 6(a) and 1 MRSA §71(12) on every field', () => {
    const c = 'M.R. Civ. P. 6(a); 1 MRSA §71(12)'
    expect(packById('me').counting).toEqual({
      dayCounting: { citation: c },
      businessDays: { citation: c },
      rollForward: { scope: 'after_filing_windows', citation: c },
      beforeDirection: { move: 'stay', citation: c },
      shortPeriod: { underDays: null, citation: c },
    })
  })

  it('the xx policy differs from New Hampshire on every field', () => {
    const nh = packById('nh').counting
    expect(XX_PACK.counting.rollForward.scope).toBe('every_after_period')
    expect(XX_PACK.counting.beforeDirection.move).toBe('earlier')
    expect(XX_PACK.counting.shortPeriod.underDays).toBe(7)
    for (const field of [
      'dayCounting',
      'businessDays',
      'rollForward',
      'beforeDirection',
      'shortPeriod',
    ] as const)
      expect(XX_PACK.counting[field]).not.toEqual(nh[field])
  })

  it('xx citations are the declared ones', () => {
    expect(XX_PACK.counting.dayCounting.citation).toBe('Vellmora Calendar Act 2')
    expect(XX_PACK.counting.businessDays.citation).toBe('Vellmora Calendar Act 3')
    expect(XX_PACK.counting.rollForward.citation).toBe('Vellmora Calendar Act 7')
    expect(XX_PACK.counting.beforeDirection.citation).toBe('Vellmora Calendar Act 4')
    expect(XX_PACK.counting.shortPeriod.citation).toBe('Vellmora Calendar Act 5')
  })

  it('the xx citation shim takes the business day sentence from the business days field', () => {
    expect(XX_PACK.countingCitations).toEqual({
      dayCounting: 'Vellmora Calendar Act 2',
      businessDayRoll: 'Vellmora Calendar Act 3',
    })
  })

  it('New Hampshire and Maine mark every holiday closed by law', () => {
    for (const id of ['nh', 'me'])
      for (const year of [2026, 2027, 2028, 2029])
        expect(
          packById(id)
            .holidays(year)
            .every((h) => h.status === 'closed_by_law'),
        ).toBe(true)
  })

  it('xx has one holiday the office may close, with a key', () => {
    expect(XX_PACK.holidays(2027)).toContainEqual({
      date: '2027-10-14',
      name: 'Lantern Day',
      citation: 'Vellmora Calendar Act 6',
      status: 'office_may_close',
      key: 'lantern_day',
    })
    expect(XX_PACK.holidays(2027)).toContainEqual(
      expect.objectContaining({ date: '2027-03-03', status: 'closed_by_law' }),
    )
  })

  it('the pack-only calendar closes Founding Day but not Lantern Day', () => {
    withPackForTest(XX_PACK, () => {
      expect(packHolidayCalendar().isHoliday('2027-03-03' as CivilDate)).toBe(true)
      expect(packHolidayCalendar().isHoliday('2027-10-14' as CivilDate)).toBe(false)
    })
  })
})
