import { applies } from '@/features/notices/requirementsFor'
import { withPackForTest } from '@/features/packs/registry'
import type {
  LocalOptionCondition,
  LocalOptionValues,
  NoticeRequirementRule,
} from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_OPTION_NOTICE_RULE } from '@/test/packs/xx/optionNotice'
import { type FieldProbe, probe } from './probe'

const BASE_CONDITION: LocalOptionCondition = { option: 'xx.code', in: ['xx.code.b'] }
const SNAPSHOTS: LocalOptionValues[] = [
  { 'xx.code': 'xx.code.a', 'xx.permits_issued': true },
  { 'xx.code': 'xx.code.b', 'xx.permits_issued': true },
  { 'xx.code': 'xx.code.b', 'xx.permits_issued': false },
  { 'xx.code': null, 'xx.permits_issued': false },
]
const FLAGS = { [XX_OPTION_NOTICE_RULE.onlyWhen ?? '']: true }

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
