import { describe, expect, it } from 'vitest'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import { planRequirement } from '@/features/notices/requirementPlan'
import { withPackForTest } from '@/features/packs/registry'
import type { NoticeRequirementRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { KY_PACK } from './index'

const d = (s: string) => s as CivilDate
const PUBLICATION_KEY = 'ky.boa.appeal_publication'

function publicationRule(): NoticeRequirementRule {
  const rule = KY_PACK.manifest.rules.find((r) => r.key === PUBLICATION_KEY)
  if (rule === undefined || rule.kind !== 'notice_requirement') throw new Error(PUBLICATION_KEY)
  return rule
}

function planWithClosure(closedOn: string | null, hearingDate = '2027-03-19') {
  const calendar = buildTownCalendar(
    KY_PACK,
    closedOn === null
      ? []
      : [{ kind: 'one_off', closedOn: d(closedOn), reason: 'Town hall repairs', removedOn: null }],
  )
  return withPackForTest(KY_PACK, () =>
    planRequirement(publicationRule(), {
      hearingDate: d(hearingDate),
      calendar,
      flags: {},
      townLeadDays: {},
      publicChoice: null,
    }),
  )
}

describe('a newspaper publication before a Kentucky hearing', () => {
  it('keeps the 2027-03-12 cutoff when only the town office closes that day', () => {
    const plan = planWithClosure('2027-03-12')
    expect(plan?.dueOn).toBe('2027-03-12')
    expect(plan?.recommendedBy).toBeNull()
    expect(plan?.countingMethod).not.toContain('office is closed')
  })

  it('still moves a cutoff on Memorial Day 2027-05-31 to the next open day', () => {
    const plan = planWithClosure(null, '2027-06-07')
    expect(plan?.dueOn).toBe('2027-06-01')
    expect(plan?.recommendedBy).toBe('2027-05-28')
  })

  it('does not move the cutoff to a day the town office is closed after a weekend', () => {
    const plan = planWithClosure('2027-03-15', '2027-03-20')
    expect(plan?.dueOn).toBe('2027-03-15')
  })
})
