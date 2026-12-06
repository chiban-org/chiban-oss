import {
  type ApplicationStage,
  isFinished,
  isUnderReview,
} from '@/features/applications/applicationStage'

export function mayAssignReviewers(stage: ApplicationStage): boolean {
  return isUnderReview(stage)
}

export function mayAddToRecord(stage: ApplicationStage): boolean {
  return !isFinished(stage)
}

export function atIntake(stage: ApplicationStage): boolean {
  return !stage.draft && stage.category === 'intake'
}
