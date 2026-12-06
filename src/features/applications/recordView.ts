import { type ApplicationStage, isInForce } from './applicationStage'

export interface RecordViewInput {
  recordsInspections: boolean
  managesWorkflow: boolean
  issuesPermits: boolean
  stage: ApplicationStage
  inspectionCount: number
}

export type RecordView = 'inspector' | 'office'

export function recordViewFor(input: RecordViewInput): RecordView {
  if (!input.recordsInspections || input.managesWorkflow || input.issuesPermits) return 'office'
  return isInForce(input.stage) || input.inspectionCount > 0 ? 'inspector' : 'office'
}
