import { describe, expect, it } from 'vitest'
import { clockShapeIssues } from '@/features/packs/schema/clockShapeIssues'
import { XX_CONTINUOUS } from '@/test/packs/xx/continuousLead'

const lead = XX_CONTINUOUS

describe('clockShapeIssues', () => {
  it('accepts a continuous clock that counts in days', () => {
    expect(clockShapeIssues([lead])).toEqual([])
  })

  it('refuses continuous on a business-day clock', () => {
    expect(
      clockShapeIssues([
        { ...lead, continuous: true, length: { unit: 'business_days', value: 5 } },
      ]),
    ).toEqual([`clock ${lead.key} is continuous and must count in days`])
  })

  it('refuses continuous on a clock that ends at the next regular meeting', () => {
    expect(
      clockShapeIssues([
        {
          ...lead,
          length: {
            unit: 'days',
            value: 14,
            earlierOfNextRegularMeeting: { boardKind: 'land_board', noticeRuleKey: 'k' },
          },
        },
      ]),
    ).toEqual([`clock ${lead.key} is continuous and must count in days`])
  })
})
