import type { NowStep, PlanAction } from './workPlanTypes'

export interface LegislativeWait {
  boardName: string
  transmitted: boolean
}

const NOTE = 'Use the map amendment section below.'

export function legislativeStep(wait: LegislativeWait, secondary: PlanAction[]): NowStep {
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
