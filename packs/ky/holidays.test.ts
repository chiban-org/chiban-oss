import { describe, expect, it } from 'vitest'
import { KY_HOLIDAY_CITATION, KY_THANKSGIVING_NAME, kyLegalHolidays } from './holidays'

describe('Kentucky legal holidays', () => {
  it('lists the KRS 2.110 holidays for 2027 on their own dates', () => {
    expect(kyLegalHolidays(2027).map((h) => h.date)).toEqual([
      '2027-01-01',
      '2027-01-18',
      '2027-01-19',
      '2027-01-30',
      '2027-02-12',
      '2027-02-15',
      '2027-05-31',
      '2027-06-03',
      '2027-07-04',
      '2027-09-06',
      '2027-10-11',
      '2027-11-11',
      '2027-11-25',
      '2027-12-25',
    ])
  })

  it('does not move a weekend holiday', () => {
    expect(kyLegalHolidays(2027).find((h) => h.name === 'Independence Day')?.date).toBe(
      '2027-07-04',
    )
  })

  it('gives every holiday a distinct key', () => {
    const keys = kyLegalHolidays(2027).map((h) => h.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('does not observe a Sunday holiday on Monday', () => {
    const dates = kyLegalHolidays(2027).map((h) => h.date)
    expect(dates).toContain('2027-07-04')
    expect(dates).not.toContain('2027-07-05')
  })

  it('names the thanksgiving day as phase 1 does', () => {
    expect(kyLegalHolidays(2027).find((h) => h.date === '2027-11-25')?.name).toBe(
      KY_THANKSGIVING_NAME,
    )
  })

  it('cites KRS 2.110(1) on every entry', () => {
    expect(KY_HOLIDAY_CITATION).toBe('KRS 2.110(1)')
    expect(new Set(kyLegalHolidays(2027).map((h) => h.citation))).toEqual(new Set(['KRS 2.110(1)']))
  })
})
