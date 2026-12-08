import { describe, expect, it } from 'vitest'
import { AppError } from '@/constants/errorIds'
import { compareDueNullsLast, dueOf, NO_FIXED_DATE, requireDue } from '@/features/clocks/clockDue'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate

describe('a clock due that may be absent', () => {
  it('sorts dated clocks first and the undated one last', () => {
    expect([null, d('2027-01-02'), d('2027-01-01')].sort(compareDueNullsLast)).toEqual([
      '2027-01-01',
      '2027-01-02',
      null,
    ])
  })
  it('names a clock with no due date', () => {
    expect(NO_FIXED_DATE).toBe('No fixed date')
  })
  it('reads the current due, or none', () => {
    expect(dueOf({ currentDue: '2027-01-02' })).toBe('2027-01-02')
    expect(dueOf({ currentDue: null })).toBeNull()
  })
  it('refuses to read a due a dated rule should have', () => {
    expect(() => requireDue({ id: 'c1', currentDue: null })).toThrow(AppError)
  })
})
