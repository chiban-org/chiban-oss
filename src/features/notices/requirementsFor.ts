import type { DeterminationFlags } from '@/features/determinations/flags'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { NoticeRequirementRule, ProceedingClassification } from '@/features/packs/schema'

export function applies(
  rule: NoticeRequirementRule,
  flags: DeterminationFlags,
  stage: NoticeRequirementRule['stage'] = 'before_hearing',
): boolean {
  return rule.stage === stage && (rule.onlyWhen === undefined || flags[rule.onlyWhen] === true)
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
): NoticeRequirementRule[] {
  return noticeRequirementRules(classification).filter((rule) => applies(rule, flags, stage))
}

export function hasReceiptNotices(classification: ProceedingClassification): boolean {
  return noticeRequirementRules(classification).some((rule) => rule.stage === 'on_receipt')
}
