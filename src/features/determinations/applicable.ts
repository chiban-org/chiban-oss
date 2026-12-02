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

const STAGES = ['before_hearing', 'on_receipt'] as const

function stageIndependentKeys(classification: ProceedingClassification): string[] {
  return [
    ...(classification.abutters?.conditionalRoles ?? []).map((c) => c.when),
    ...classification.mandatoryRuleKeys.flatMap(clockDeterminationKeys),
  ]
}

export function applicableDeterminationKeys(
  classification: ProceedingClassification,
  stage: Stage | null = null,
): string[] {
  const everyStage = STAGES.flatMap((s) => noticeDeterminationKeys(classification, s))
  if (stage === null) {
    return [...new Set([...everyStage, ...stageIndependentKeys(classification)])]
  }
  const staged = noticeDeterminationKeys(classification, stage)
  const unstaged =
    stage === 'before_hearing'
      ? stageIndependentKeys(classification).filter((key) => !everyStage.includes(key))
      : []
  return [...new Set([...staged, ...unstaged])]
}
