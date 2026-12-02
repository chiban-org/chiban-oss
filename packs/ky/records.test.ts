import { describe, expect, it } from 'vitest'
import { KY_RESIDENCY } from './records'

describe('Kentucky records requests', () => {
  it('lists the KRS 61.870(10) categories with news-gathering outside the statement', () => {
    expect(KY_RESIDENCY.categories.map((c) => c.key)).toEqual([
      'individual',
      'domestic_business',
      'foreign_business',
      'employed_in_state',
      'property_owner',
      'authorized_agent',
      'news_gathering',
    ])
    expect(KY_RESIDENCY.categories.filter((c) => !c.inStatement).map((c) => c.key)).toEqual([
      'news_gathering',
    ])
    expect(KY_RESIDENCY.citation).toBe('KRS 61.872(2)(a)')
  })
})
