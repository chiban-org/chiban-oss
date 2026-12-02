import { describe, expect, it } from 'vitest'
import { planRequirement } from '@/features/notices/requirementPlan'
import { packTownCalendar } from '@/features/packs/holidays'
import { loadPack } from '@/features/packs/loadPack'
import { withPackForTest } from '@/features/packs/registry'
import { xxWetlandPack } from '@/test/packs/xx/wetland'
import type { CivilDate } from '@/types/civilDate'
import { recipientRoleLabel } from './recipientRoleLabels'

function noticeRule(key: string) {
  const rule = loadPack().rules.find((r) => r.key === key)
  if (rule === undefined || rule.kind !== 'notice_requirement') throw new Error(key)
  return rule
}

describe('xx agency recipient', () => {
  it('plans the wetland notice to the fictional agency and labels it from the pack', () =>
    withPackForTest(xxWetlandPack(), () => {
      const plan = planRequirement(noticeRule('xx.zba.notice.wetland'), {
        hearingDate: '2027-05-04' as CivilDate,
        calendar: packTownCalendar(),
        flags: { 'xx.wetland_buffer': true },
        townLeadDays: {},
        publicChoice: null,
      })
      expect(plan?.recipients).toEqual({ roles: ['water_office'] })
      expect(recipientRoleLabel('water_office')).toBe('Vellmora Water Office')
    }))
})
