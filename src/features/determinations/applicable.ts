import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { NoticeRequirementRule, ProceedingClassification } from '@/features/packs/schema'
import { clockFactConditions } from '@/features/packs/schema/clockFacts'

type Stage = NoticeRequirementRule['stage']

function clockDeterminationKeys(ruleKey: string): string[] {
  const rule = ruleByKey(loadPack(), ruleKey)
  return rule.kind === 'clock'
    ? clockFactConditions(rule).flatMap((c) => (c.fact === 'determination' ? [c.key] : []))
    : []
}

export function noticeDeterminationKeys(
  classification: ProceedingClassification,
  stage: Stage,
): string[] {
  const rules = classification.noticeRequirementKeys.flatMap((key) => {
    const rule = ruleByKey(loadPack(), key)
    return rule.kind === 'notice_requirement' && rule.stage === stage ? [rule] : []
  })
  return rules.flatMap((rule) => [
    ...(rule.onlyWhen === undefined ? [] : [rule.onlyWhen]),
    ...clockDeterminationKeys(rule.leadRuleKey),
  ])
}

export function applicableDeterminationKeys(
  classification: ProceedingClassification,
  stage: Stage | null = null,
): string[] {
  const staged =
    stage === null
      ? (['before_hearing', 'on_receipt'] as const).flatMap((s) =>
          noticeDeterminationKeys(classification, s),
        )
      : noticeDeterminationKeys(classification, stage)
  const stageIndependent =
    stage === null || stage === 'before_hearing'
      ? [
          ...(classification.abutters?.conditionalRoles ?? []).map((c) => c.when),
          ...classification.mandatoryRuleKeys.flatMap(clockDeterminationKeys),
        ]
      : []
  return [...new Set([...staged, ...stageIndependent])]
}
