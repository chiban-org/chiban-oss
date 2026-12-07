import { describe, expect, it } from 'vitest'
import type { CivilDate } from '@/types/civilDate'
import { excludedDaysOf } from './excludedDays'
import { unionDays } from './holdPause'

const d = (s: string) => s as CivilDate

describe('excluded days by ground', () => {
  it('totals excluded days by ground and keeps the union for tolling', () => {
    const pauses = [
      { holdKind: 'xx.deficiency', from: d('2027-04-11'), to: d('2027-05-01') },
      { holdKind: 'xx.review_pause', from: d('2027-04-21'), to: d('2027-05-11') },
    ]
    expect(excludedDaysOf(pauses)).toEqual({ 'xx.deficiency': 20, 'xx.review_pause': 20 })
    expect(unionDays(pauses)).toBe(30)
  })

  it('counts overlapping spans of one ground once', () => {
    const pauses = [
      { holdKind: 'xx.deficiency', from: d('2027-04-11'), to: d('2027-05-01') },
      { holdKind: 'xx.deficiency', from: d('2027-04-21'), to: d('2027-05-11') },
    ]
    expect(excludedDaysOf(pauses)).toEqual({ 'xx.deficiency': 30 })
  })
})
