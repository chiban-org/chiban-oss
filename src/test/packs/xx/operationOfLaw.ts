import type { OperationOfLawConsequence } from '@/features/packs/schema'

export const XX_AUTOMATIC_KEY = 'xx.bp.decision'
export const XX_REQUEST_KEY = 'xx.zba.hearing'

export const XX_AUTOMATIC_CONSEQUENCE: OperationOfLawConsequence = {
  kind: 'by_operation_of_law',
  text: 'Failure to decide within the period is a refusal.',
  trigger: 'automatic',
  result: 'refused',
  satisfiedBy: 'decision_notice',
  showsOutcomeAndAppeal: true,
}

export const XX_REQUEST_CONSEQUENCE: OperationOfLawConsequence = {
  kind: 'by_operation_of_law',
  text: 'If the board does not hear the variance in time, the governing body may certify approval on request.',
  trigger: 'on_request',
  result: 'approved',
  satisfiedBy: 'decision',
  showsOutcomeAndAppeal: false,
}
