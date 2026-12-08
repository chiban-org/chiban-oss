import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { HOURS_CLOCK, PRODUCTION_CLOCK } from '@/test/packs/xx/vocabulary/clockStarts'
import { countingText, lengthText } from './stateDeadlines'

beforeAll(() => setActivePackForTest(XX_LIFECYCLE))
afterAll(() => setActivePackForTest(null))

describe('the state pack page for clock start lengths', () => {
  it('describes an hours clock', () => {
    expect(lengthText(HOURS_CLOCK)).toMatch(/^48 hours after /)
    expect(countingText(HOURS_CLOCK)).toBe(
      'Hours, counted straight through from the moment it starts: weekends and holidays count, and the time does not move.',
    )
  })

  it('describes a stated date under a ceiling', () => {
    expect(lengthText(PRODUCTION_CLOCK)).toMatch(
      /^The date stated on the move, but no later than 25 business days after /,
    )
    expect(countingText(PRODUCTION_CLOCK)).toMatch(
      /^The stated date is used as given\. The limit is counted this way: Business days: /,
    )
  })
})
