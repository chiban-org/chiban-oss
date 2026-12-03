import { describe, expect, it } from 'vitest'
import { computeDue } from '@/features/clocks/computeDue'
import { computeRuleDue } from '@/features/clocks/ruleEngine'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { kyLegalHolidays } from './holidays'
import { KY_PACK } from './index'

function kyRecordsDue(start: string): string {
  const calendar = buildTownCalendar(KY_PACK, [])
  return computeDue({
    start: start as CivilDate,
    length: { unit: 'business_days', value: 5 },
    direction: 'after',
    clockType: 'action_due',
    holidays: calendar.current,
    policy: KY_PACK.counting,
  }).due
}

describe('Kentucky counting', () => {
  it('counts KRS 2.110 days as legal holidays whether or not the office opens', () => {
    expect(kyLegalHolidays(2027).length).toBeGreaterThan(0)
    expect(KY_PACK.holidays(2027).every((h) => h.status === 'legal_holiday')).toBe(true)
  })

  it('answers a request received Friday 2026-11-06 by Monday 2026-11-16, skipping Veterans Day', () => {
    expect(kyRecordsDue('2026-11-06')).toBe('2026-11-16')
  })

  it('counts one-off closures only as a last day', () => {
    expect(KY_PACK.counting.officeClosures).toEqual({
      intermediate: 'count',
      citation: 'KRS 446.030(1)(a)',
    })
  })
})

const d = (s: string) => s as CivilDate

function kyClock(key: string): ClockRule {
  const rule = KY_PACK.manifest.rules.find((r) => r.key === key)
  if (rule === undefined || rule.kind !== 'clock') throw new Error(`no clock ${key}`)
  return rule
}

const open = buildTownCalendar(KY_PACK, [])

function closedOn(day: string) {
  return buildTownCalendar(KY_PACK, [
    { kind: 'one_off', closedOn: d(day), reason: 'Water main', removedOn: null },
  ])
}

const fiveBusinessDays = { unit: 'business_days', value: 5 } as const

describe('Kentucky counting through the rule engine', () => {
  it('cites KRS 61.880(1) beside KRS 446.030(1)(a) for business days', () => {
    expect(KY_PACK.counting.businessDays.citation).toBe('KRS 446.030(1)(a); KRS 61.880(1)')
  })

  it('five business days from Friday 2027-02-05 end Tuesday 2027-02-16', () => {
    expect(
      computeRuleDue(kyClock('ky.records.response'), fiveBusinessDays, d('2027-02-05'), open).due,
    ).toBe('2027-02-16')
  })

  it('a 30-day window from Friday 2027-06-04 ends Monday 2027-07-05', () => {
    expect(
      computeRuleDue(
        kyClock('ky.appeal.court'),
        { unit: 'days', value: 30 },
        d('2027-06-04'),
        open,
      ),
    ).toEqual({ due: '2027-07-05', rolledFrom: '2027-07-04' })
  })

  it('a 7-day before-hearing notice for Friday 2027-02-19 has legal cutoff 2027-02-16 and recommended target 2027-02-11', () => {
    const result = computeRuleDue(
      kyClock('ky.boa.appeal_publication_lead'),
      { unit: 'days', value: 7 },
      d('2027-02-19'),
      open,
    )
    expect(result.due).toBe('2027-02-16')
    expect(result.recommendedBy).toBe('2027-02-11')
  })

  it('a town closure on Wednesday 2027-03-03 does not lengthen five business days from Monday 2027-03-01', () => {
    expect(
      computeRuleDue(
        kyClock('ky.records.response'),
        fiveBusinessDays,
        d('2027-03-01'),
        closedOn('2027-03-03'),
      ).due,
    ).toBe('2027-03-08')
  })

  it('a town closure on 2027-03-08 rolls that last day to 2027-03-09', () => {
    expect(
      computeRuleDue(
        kyClock('ky.records.response'),
        fiveBusinessDays,
        d('2027-03-01'),
        closedOn('2027-03-08'),
      ).due,
    ).toBe('2027-03-09')
  })
})
