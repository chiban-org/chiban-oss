import type { NowStep, PlanAction } from './workPlanTypes'

export interface LegislativeWait {
  boardName: string
  transmitted: boolean
  awaitingReview?: string
}

const NOTE = 'Use the map amendment section below.'

function reviewRequestStep(wait: LegislativeWait, secondary: PlanAction[]): NowStep {
  const dated =
    wait.awaitingReview === undefined || wait.awaitingReview === '' ? '' : `${wait.awaitingReview} `
  return {
    key: 'legislative.review_request',
    task: 'Wait for a review request or for the recommendation to become final',
    actor: 'town',
    note: `${dated}Use the map amendment section below to record a review request.`,
    action: null,
    secondary,
    warnings: [],
  }
}

export function legislativeStep(wait: LegislativeWait, secondary: PlanAction[]): NowStep {
  if (wait.awaitingReview !== undefined) return reviewRequestStep(wait, secondary)
  const sent = wait.transmitted
  return {
    key: sent ? 'legislative.action' : 'legislative.transmittal',
    task: sent
      ? `Record the final action of the ${wait.boardName}`
      : `Send the recommendation to the ${wait.boardName}`,
    actor: sent ? 'board' : 'town',
    note: NOTE,
    action: null,
    secondary,
    warnings: [],
  }
}
