import type { PlanFinding } from '@/features/mapAmendments/recommendationTypes'

const PLAN_FINDING_LABELS: readonly (readonly [PlanFinding, string])[] = [
  ['agrees_with_plan', 'The amendment agrees with the comprehensive plan'],
  [
    'existing_zoning_inappropriate',
    'The existing zoning is inappropriate and the proposed zoning is appropriate',
  ],
  [
    'major_changes_unanticipated',
    'Major economic, physical or social changes in the area, not anticipated in the comprehensive plan, have substantially altered its basic character',
  ],
]

export function planFindingOptions(noneLabel: string): readonly (readonly [string, string])[] {
  return [['', noneLabel], ...PLAN_FINDING_LABELS]
}
