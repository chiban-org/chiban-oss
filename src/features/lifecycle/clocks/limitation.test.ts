import { describe, expect, it } from 'vitest'
import { barredBy, startFromDate } from '@/features/lifecycle/clocks/limitation'
import type { FactClock } from '@/features/lifecycle/facts/types'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const RULES = [{ key: 'xx.enf.limitation', bars: ['open_enforcement'] }]

describe('barredBy', () => {
  it('bars a listed move once the clock has elapsed', () => {
    const clocks: FactClock[] = [
      { ruleKey: 'xx.enf.limitation', status: 'overdue', currentDue: d('2027-01-11') },
    ]
    expect(barredBy(clocks, RULES, 'open_enforcement', d('2027-01-12'))).toEqual({
      ruleKey: 'xx.enf.limitation',
      due: '2027-01-11',
    })
    expect(barredBy(clocks, RULES, 'close_case', d('2027-01-12'))).toBeNull()
  })
  it('does not bar on the last day, without a due date or once the clock is met', () => {
    const running: FactClock = {
      ruleKey: 'xx.enf.limitation',
      status: 'running',
      currentDue: d('2027-01-11'),
    }
    expect(barredBy([running], RULES, 'open_enforcement', d('2027-01-11'))).toBeNull()
    expect(
      barredBy([{ ...running, currentDue: null }], RULES, 'open_enforcement', d('2027-02-01')),
    ).toBeNull()
    expect(
      barredBy([{ ...running, status: 'met' }], RULES, 'open_enforcement', d('2027-02-01')),
    ).toBeNull()
  })
})

describe('startFromDate', () => {
  it('reads the start from the named payload field', () =>
    expect(startFromDate({ field: 'violation_on' }, { violation_on: '2012-01-10' })).toBe(
      '2012-01-10',
    ))
  it('gives nothing when the field is missing', () =>
    expect(startFromDate({ field: 'violation_on' }, {})).toBeNull())
})
