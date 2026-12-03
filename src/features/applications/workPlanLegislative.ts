import type { NowStep, PlanAction } from './workPlanTypes'

export interface LegislativeWait {
  boardName: string
}

export function legislativeStep(wait: LegislativeWait, secondary: PlanAction[]): NowStep {
  return {
    key: 'legislative.action',
    task: `Record the final action of the ${wait.boardName}`,
    actor: 'board',
    note: 'Use the map amendment section below.',
    action: null,
    secondary,
    warnings: [],
  }
}
