import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { effectiveBindings } from '@/features/config/bindings'
import { regionalImpactDetermination } from '@/features/determinations/declared'
import { clockDeterminationKeys, neededDeterminations } from '@/features/determinations/flags'
import { noticeRequirementRules } from '@/features/notices/requirementsFor'
import { loadPack } from '@/features/packs/loadPack'
import type { NoticeRequirementRule, ProceedingClassification } from '@/features/packs/schema'

type Stage = NoticeRequirementRule['stage']

export interface DeterminationScope {
  classification: ProceedingClassification
  boundRuleKeys: readonly string[]
}

export function classificationScope(classification: ProceedingClassification): DeterminationScope {
  return { classification, boundRuleKeys: classification.mandatoryRuleKeys }
}

export function applicationScope(typeBody: ApplicationTypeBody): DeterminationScope | undefined {
  const pack = loadPack()
  const classification = pack.classifications.find((c) => c.key === typeBody.classification)
  if (classification === undefined) return undefined
  return { classification, boundRuleKeys: effectiveBindings(typeBody, pack) }
}

function noticeDeterminationKeys(classification: ProceedingClassification, stage: Stage): string[] {
  const keys = neededDeterminations(noticeRequirementRules(classification), stage)
  return keys.filter((key) => key !== regionalImpactDetermination()?.key)
}

const STAGES = ['before_hearing', 'on_receipt'] as const

function stageIndependentKeys(scope: DeterminationScope): string[] {
  const packRuleKeys = new Set(loadPack().rules.map((r) => r.key))
  return [
    ...(scope.classification.abutters?.conditionalRoles ?? []).map((c) => c.when),
    ...(scope.classification.determinationKeys ?? []),
    ...scope.boundRuleKeys.filter((key) => packRuleKeys.has(key)).flatMap(clockDeterminationKeys),
  ].filter((key) => key !== regionalImpactDetermination()?.key)
}

export function applicableDeterminationKeys(
  scope: DeterminationScope,
  stage: Stage | null = null,
): string[] {
  const { classification } = scope
  const everyStage = STAGES.flatMap((s) => noticeDeterminationKeys(classification, s))
  if (stage === null) {
    const exempt = classification.restrictionExemptDetermination
    return [
      ...new Set([
        ...everyStage,
        ...stageIndependentKeys(scope),
        ...(exempt === undefined ? [] : [exempt]),
      ]),
    ]
  }
  const staged = noticeDeterminationKeys(classification, stage)
  const unstaged =
    stage === 'before_hearing'
      ? stageIndependentKeys(scope).filter((key) => !everyStage.includes(key))
      : []
  return [...new Set([...staged, ...unstaged])]
}
