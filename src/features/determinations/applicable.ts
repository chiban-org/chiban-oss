import { regionalImpactDetermination } from '@/features/determinations/declared'
import { clockDeterminationKeys, neededDeterminations } from '@/features/determinations/flags'
import { noticeRequirementRules } from '@/features/notices/requirementsFor'
import type { NoticeRequirementRule, ProceedingClassification } from '@/features/packs/schema'

type Stage = NoticeRequirementRule['stage']

function noticeDeterminationKeys(classification: ProceedingClassification, stage: Stage): string[] {
  const keys = neededDeterminations(noticeRequirementRules(classification), stage)
  return keys.filter((key) => key !== regionalImpactDetermination()?.key)
}

const STAGES = ['before_hearing', 'on_receipt'] as const

function stageIndependentKeys(classification: ProceedingClassification): string[] {
  return [
    ...(classification.abutters?.conditionalRoles ?? []).map((c) => c.when),
    ...classification.mandatoryRuleKeys.flatMap(clockDeterminationKeys),
  ].filter((key) => key !== regionalImpactDetermination()?.key)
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
