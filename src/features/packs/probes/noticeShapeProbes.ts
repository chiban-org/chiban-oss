import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DeterminationFlags } from '@/features/determinations/flags'
import { planRequirement } from '@/features/notices/requirementPlan'
import { packTownCalendar } from '@/features/packs/holidays'
import { type FieldProbe, packRule, probe } from '@/features/packs/probes/probe'
import { type NoticeRequirementRule, PackRuleSchema } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const BASE_KEY = 'nh.zba.notice_req.mail'
const NO_FLAGS: DeterminationFlags = { 'nh.regional_impact': false, 'nh.des_proximity': false }
const WINDOW = { unit: 'days', value: 21 } as const

function baseRule(): NoticeRequirementRule {
  const rule = packRule(BASE_KEY)
  if (rule.kind !== 'notice_requirement') throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'shape')
  return { ...rule, earliestBefore: WINDOW }
}

export function noticeShapeProbes(): Record<string, FieldProbe> {
  return {
    'notice_requirement.earliestBefore.value': probe<NoticeRequirementRule>({
      base: baseRule,
      mutate: (r) => ({ ...r, earliestBefore: { unit: 'days', value: 35 } }),
      observe: (rule) =>
        planRequirement(rule, {
          hearingDate: '2027-04-14' as CivilDate,
          calendar: packTownCalendar(),
          flags: NO_FLAGS,
          townLeadDays: {},
          publicChoice: null,
        })?.earliestOn,
    }),
    'notice_requirement.earliestBefore.unit': probe<NoticeRequirementRule>({
      base: baseRule,
      mutate: (r) => ({ ...r, earliestBefore: { unit: 'months' as never, value: 21 } }),
      observe: (rule) => PackRuleSchema.safeParse(rule).success,
    }),
  }
}
