import { describe, expect, it } from 'vitest'
import { planFindingOptions } from './planFindingOptions'

describe('the KRS 100.213(1) finding choices', () => {
  it('states both parts of each fallback finding', () =>
    expect(new Map(planFindingOptions('No plan finding'))).toEqual(
      new Map([
        ['', 'No plan finding'],
        ['agrees_with_plan', 'The amendment agrees with the comprehensive plan'],
        [
          'existing_zoning_inappropriate',
          'The existing zoning is inappropriate and the proposed zoning is appropriate',
        ],
        [
          'major_changes_unanticipated',
          'Major economic, physical or social changes in the area, not anticipated in the comprehensive plan, have substantially altered its basic character',
        ],
      ]),
    ))
})
