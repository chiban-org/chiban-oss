import type { DeterminationFlags } from '@/features/determinations/flags'
import { conditionHolds } from '@/features/localOptions/evaluate'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type {
  LocalOptionValues,
  NoticeRequirementRule,
  ProceedingClassification,
} from '@/features/packs/schema'

export function enabledUnder(
  rules: readonly NoticeRequirementRule[],
  options: LocalOptionValues,
): NoticeRequirementRule[] {
  return rules.filter(
    (rule) =>
      rule.appliesWhen === undefined ||
      conditionHolds(rule.appliesWhen, options, loadPack().localOptions),
  )
}

export function applies(
  rule: NoticeRequirementRule,
  flags: DeterminationFlags,
  stage: NoticeRequirementRule['stage'] = 'before_hearing',
  options: LocalOptionValues = {},
): boolean {
  return (
    rule.stage === stage &&
    (rule.onlyWhen === undefined || flags[rule.onlyWhen] === true) &&
    enabledUnder([rule], options).length === 1
  )
}

export function noticeRequirementRules(
  classification: ProceedingClassification,
): NoticeRequirementRule[] {
  const pack = loadPack()
  return classification.noticeRequirementKeys.flatMap((key) => {
    const rule = ruleByKey(pack, key)
    return rule.kind === 'notice_requirement' ? [rule] : []
  })
}

export function requirementsFor(
  classification: ProceedingClassification,
  flags: DeterminationFlags,
  stage: NoticeRequirementRule['stage'] = 'before_hearing',
  options: LocalOptionValues = {},
): NoticeRequirementRule[] {
  return noticeRequirementRules(classification).filter((rule) =>
    applies(rule, flags, stage, options),
  )
}

export function hasReceiptNotices(classification: ProceedingClassification): boolean {
  return noticeRequirementRules(classification).some((rule) => rule.stage === 'on_receipt')
}
