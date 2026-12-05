import { describe, expect, it } from 'vitest'
import type { FactEvent } from '@/features/lifecycle/facts/types'
import type { CivilDate } from '@/types/civilDate'
import { satisfiedOn } from './satisfiers'

const ev = (key: string, seq: number, on: string): FactEvent => ({
  key,
  seq,
  effectiveOn: on as CivilDate,
})
const events = [
  ev('decided', 3, '2027-02-10'),
  ev('xx.review_opened', 5, '2027-03-01'),
  ev('issued', 6, '2027-03-05'),
  ev('decided', 8, '2027-03-18'),
]

describe('satisfiedOn', () => {
  it('ignores events from before the clock started', () => {
    expect(satisfiedOn(['decided'], events, 5)).toBe('2027-03-18')
    expect(satisfiedOn(['decided'], events, 8)).toBeNull()
    expect(satisfiedOn(['decided'], events, null)).toBe('2027-02-10')
  })

  it('meets any listed key on the first one', () =>
    expect(satisfiedOn(['issued', 'decided'], events, 4)).toBe('2027-03-05'))

  it('meets allOf when the last needed event arrives', () => {
    expect(satisfiedOn({ allOf: ['decided', 'issued'] }, events, 4)).toBe('2027-03-18')
    expect(satisfiedOn({ allOf: ['decided', 'issued'] }, events, 2)).toBe('2027-03-05')
    expect(satisfiedOn({ allOf: ['decided', 'xx.never'] }, events, 0)).toBeNull()
  })

  it('is never met when the rule names no satisfier', () =>
    expect(satisfiedOn(undefined, events, 0)).toBeNull())
})
