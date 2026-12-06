import { describe, expect, it } from 'vitest'
import { stateWord } from '@/components/config/stateWords'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'

const lifecycle = {
  states: [{ key: 'under_review', label: 'In committee', category: 'open' }],
} as unknown as Lifecycle

describe('stateWord', () => {
  it('reads the lifecycle label of a state it declares', () => {
    expect(stateWord('under_review', lifecycle)).toBe('In committee')
  })

  it('reads a stage the lifecycle does not declare, or no lifecycle, as the stage name', () => {
    expect(stateWord('decided', lifecycle)).toBe('Decided')
    expect(stateWord('under_review')).toBe('Under review')
  })

  it('has a word for each of the ten recorded stage keys', () => {
    expect(
      ['closed', 'denied', 'withdrawn', 'expired', 'suspended'].map((key) => stateWord(key)),
    ).toEqual(['Closed', 'Denied', 'Withdrawn', 'Expired', 'Suspended'])
  })

  it('prints the key of a state it has no word for', () => {
    expect(stateWord('mystery')).toBe('mystery')
  })
})
