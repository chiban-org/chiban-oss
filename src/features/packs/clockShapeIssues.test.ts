import { describe, expect, it } from 'vitest'
import type { FactCondition } from '@/features/packs/schema'
import { clockShapeIssues } from '@/features/packs/schema/clockShapeIssues'
import { XX_CONTINUOUS } from '@/test/packs/xx/continuousLead'
import { XX_PACK_MANIFEST } from '@/test/packs/xx/manifest'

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

  it('refuses a notice lead whose length is chosen by a fact notice planning cannot read', () => {
    const mailed = XX_PACK_MANIFEST.rules.find((r) => r.key === 'xx.zba.notice.mail')
    if (mailed === undefined) throw new TypeError('the fixture has the mailed notice')
    const byCount: FactCondition = {
      fact: 'count',
      of: { event: 'received' },
      scope: 'case',
      gte: 2,
    }
    const byOption: FactCondition = { fact: 'localOption', option: 'xx.long_lead', is: true }
    const leadBy = (when: FactCondition) => ({
      ...lead,
      continuous: undefined,
      length: { unit: 'days' as const, cases: [{ when, value: 21 }], otherwise: 14 },
    })
    expect(clockShapeIssues([leadBy(byOption), mailed])).toEqual([])
    expect(clockShapeIssues([leadBy(byCount), mailed])).toEqual([
      `notice_requirement xx.zba.notice.mail: lead clock ${lead.key} chooses its length by the count fact, which notice planning cannot read`,
    ])
    expect(
      clockShapeIssues([leadBy({ fact: 'atLeast', n: 1, of: [byOption, byCount] }), mailed]),
    ).toHaveLength(1)
  })
})
