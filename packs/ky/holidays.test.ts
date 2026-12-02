import { describe, expect, it } from 'vitest'
import { kyLegalHolidays } from './holidays'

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
})
