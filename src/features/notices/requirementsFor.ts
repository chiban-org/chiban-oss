import type { DeterminationFlags } from '@/features/determinations/flags'
import { loadPack } from '@/features/packs/loadPack'
import type { NoticeRequirementRule, ProceedingClassification } from '@/features/packs/schema'

export function applies(
  rule: NoticeRequirementRule,
  flags: DeterminationFlags,
  stage: NoticeRequirementRule['stage'] = 'before_hearing',
): boolean {
  return rule.stage === stage && (rule.onlyWhen === undefined || flags[rule.onlyWhen] === true)
}

export function requirementsFor(
  classification: ProceedingClassification,
  flags: DeterminationFlags,
  stage: NoticeRequirementRule['stage'] = 'before_hearing',
): NoticeRequirementRule[] {
  const rules = loadPack().rules
  return classification.noticeRequirementKeys.flatMap((key) => {
    const rule = rules.find((r) => r.key === key)
    return rule !== undefined && rule.kind === 'notice_requirement' && applies(rule, flags, stage)
      ? [rule]
      : []
  })
}

export function hasReceiptNotices(classification: ProceedingClassification): boolean {
  const rules = loadPack().rules
  return classification.noticeRequirementKeys.some((key) => {
    const rule = rules.find((r) => r.key === key)
    return rule !== undefined && rule.kind === 'notice_requirement' && rule.stage === 'on_receipt'
  })
}
