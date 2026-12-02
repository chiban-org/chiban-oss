import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DeterminationFlags } from '@/features/determinations/flags'
import { planRequirement } from '@/features/notices/requirementPlan'
import { applies } from '@/features/notices/requirementsFor'
import { packTownCalendar } from '@/features/packs/holidays'
import { type FieldProbe, packRule, probe } from '@/features/packs/probes/probe'
import { withPackForTest } from '@/features/packs/registry'
import {
  type LocalOptionCondition,
  type LocalOptionValues,
  type NoticeRequirementRule,
  PackRuleSchema,
} from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_OPTION_NOTICE_RULE } from '@/test/packs/xx/optionNotice'
import type { CivilDate } from '@/types/civilDate'

const BASE_KEY = 'nh.zba.notice_req.mail'
const NO_FLAGS: DeterminationFlags = { 'nh.regional_impact': false, 'nh.des_proximity': false }
const WINDOW = { unit: 'days', value: 21 } as const
const BASE_CONDITION: LocalOptionCondition = { option: 'xx.code', in: ['xx.code.b'] }
const SNAPSHOTS: LocalOptionValues[] = [
  { 'xx.code': 'xx.code.a', 'xx.permits_issued': true },
  { 'xx.code': 'xx.code.b', 'xx.permits_issued': true },
  { 'xx.code': 'xx.code.b', 'xx.permits_issued': false },
  { 'xx.code': null, 'xx.permits_issued': false },
]
const FLAGS = { [XX_OPTION_NOTICE_RULE.onlyWhen ?? '']: true }

function baseRule(): NoticeRequirementRule {
  const rule = packRule(BASE_KEY)
  if (rule.kind !== 'notice_requirement') throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'shape')
  return { ...rule, earliestBefore: WINDOW }
}

function conditionProbe(
  prepare: (rule: NoticeRequirementRule) => NoticeRequirementRule,
  mutate: (condition: LocalOptionCondition) => LocalOptionCondition,
): FieldProbe {
  const inner = probe<NoticeRequirementRule>({
    base: () => ({ ...XX_OPTION_NOTICE_RULE, appliesWhen: BASE_CONDITION }),
    prepare,
    mutate: (rule) => ({ ...rule, appliesWhen: mutate(rule.appliesWhen ?? BASE_CONDITION) }),
    observe: (rule) => SNAPSHOTS.map((options) => applies(rule, FLAGS, 'before_hearing', options)),
  })
  return { run: () => withPackForTest(XX_PACK, () => inner.run()) }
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
    'notice_requirement.appliesWhen.option': conditionProbe(
      (rule) => rule,
      (c) => ({ ...c, option: 'xx.permits_issued' }),
    ),
    'notice_requirement.appliesWhen.is': conditionProbe(
      (rule) => ({ ...rule, appliesWhen: { option: 'xx.permits_issued', is: true } }),
      () => ({ option: 'xx.permits_issued', is: false }),
    ),
    'notice_requirement.appliesWhen.in': conditionProbe(
      (rule) => rule,
      () => ({ option: 'xx.code', in: ['xx.code.a'] }),
    ),
  }
}
