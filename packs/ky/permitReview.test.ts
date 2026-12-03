import { KY_PERMIT_REVIEW_KEYS } from '@packs/ky/restrictionClassifications'
import { KY_REVIEW_KEY, KY_REVIEW_NOTICE_KEY } from '@packs/ky/rules/permitReview'
import { describe, expect, it } from 'vitest'
import { nextPeriodDue, type RecurringClockRule } from '@/features/clocks/recurrenceRule'
import { computeRuleDue } from '@/features/clocks/ruleEngine'
import { packTownCalendar } from '@/features/packs/holidays'
import { packById, withPackForTest } from '@/features/packs/registry'
import type { ClockRule, StatePack } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const KY = packById('ky')
const d = (s: string) => s as CivilDate
const kyCalendar = () => withPackForTest(KY, () => packTownCalendar())

function clockOf(pack: StatePack, key: string): ClockRule {
  const latest = pack.manifest.rules
    .filter((r): r is ClockRule => r.kind === 'clock' && r.key === key)
    .sort((a, b) => b.version - a.version)[0]
  if (latest === undefined) throw new TypeError(`no clock ${key}`)
  return latest
}

describe('the Kentucky conditional use permit review', () => {
  it('reviews every 12 months from issuance and from each review', () => {
    expect(clockOf(KY, KY_REVIEW_KEY)).toMatchObject({
      clockType: 'action_due',
      startEvent: 'permit_issued',
      length: { unit: 'months', value: 12 },
      recurrence: { every: { unit: 'months', value: 12 } },
    })
    const calendar = kyCalendar()
    expect(
      computeRuleDue(
        clockOf(KY, KY_REVIEW_KEY),
        { unit: 'months', value: 12 },
        d('2027-03-15'),
        calendar,
      ).due,
    ).toBe('2028-03-15')
    expect(
      nextPeriodDue(clockOf(KY, KY_REVIEW_KEY) as RecurringClockRule, d('2028-03-01'), calendar),
    ).toBe('2029-03-01')
  })

  it('gives the landowner 7 days before the hearing', () => {
    const rule = clockOf(KY, KY_REVIEW_NOTICE_KEY)
    expect(
      computeRuleDue(rule, { unit: 'days', value: 7 }, d('2028-05-11'), kyCalendar()).due,
    ).toBe('2028-05-04')
  })

  it('when the seventh day before is a legal holiday the cutoff rolls later to the next open day', () => {
    const rule = clockOf(KY, KY_REVIEW_NOTICE_KEY)
    const result = computeRuleDue(rule, { unit: 'days', value: 7 }, d('2028-07-11'), kyCalendar())
    expect(result.due).toBe('2028-07-05')
    expect(result.recommendedBy).toBe('2028-07-03')
  })

  it('cites KRS 100.237 and states no consequence on both rules', () => {
    for (const key of KY_PERMIT_REVIEW_KEYS) {
      expect(clockOf(KY, key).citation.url).toBe(
        'https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=43780',
      )
      expect(clockOf(KY, key).consequence.kind).toBe('none_stated')
    }
  })

  it('declares exactly one landowner notice rule for the review hearing, among the review keys', () => {
    const noticeKeys = new Set(
      KY.manifest.rules
        .filter((r) => r.kind === 'clock' && r.startEvent === 'review_hearing_scheduled')
        .map((r) => r.key),
    )
    expect([...noticeKeys]).toEqual([KY_REVIEW_NOTICE_KEY])
    expect(KY_PERMIT_REVIEW_KEYS).toEqual([KY_REVIEW_KEY, KY_REVIEW_NOTICE_KEY])
    expect(clockOf(KY, KY_REVIEW_NOTICE_KEY)).toMatchObject({
      clockType: 'notice_lead',
      direction: 'before',
      cancelledBy: 'review_hearing_scheduled',
    })
  })

  it('the conditional use classification and its starter bind both review rules', () => {
    const cup = KY.manifest.classifications.find((c) => c.key === 'ky.boa_conditional_use')
    expect(cup).toBeDefined()
    expect(cup?.mandatoryRuleKeys).toEqual(expect.arrayContaining([...KY_PERMIT_REVIEW_KEYS]))
    const starter = KY.starters.find(
      (x) => x.applicationType.classification === 'ky.boa_conditional_use',
    )
    expect(starter?.applicationType.bindings).toEqual(
      expect.arrayContaining([...KY_PERMIT_REVIEW_KEYS]),
    )
  })
})
