import type { CoreState } from '@/features/applications/states'
import type { ScenarioDecisionFacts, ScenarioRunOutCase, StartEvent } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

interface RunOutRow {
  label: string
  typeKey: string
  state: CoreState
  event: StartEvent
  startOn: string
  decisionFacts?: ScenarioDecisionFacts
}

function runOutCase(row: RunOutRow): ScenarioRunOutCase {
  return {
    label: row.label,
    typeKey: row.typeKey,
    state: row.state,
    event: row.event,
    startOn: row.startOn as CivilDate,
    determinations: [],
    decisionFacts: row.decisionFacts ?? {},
  }
}

function lapseCase(label: string, typeKey: string): ScenarioRunOutCase {
  return runOutCase({
    label,
    typeKey,
    state: 'issued',
    event: 'permit_issued',
    startOn: '2027-03-02',
  })
}

function finalApprovalCase(
  label: string,
  typeKey: string,
  decisionFacts?: ScenarioDecisionFacts,
): ScenarioRunOutCase {
  return runOutCase({
    label,
    typeKey,
    state: 'decided',
    event: 'project_final_approval',
    startOn: '2027-05-12',
    ...(decisionFacts === undefined ? {} : { decisionFacts }),
  })
}

export const ME_RUN_OUT_CASES: readonly ScenarioRunOutCase[] = [
  runOutCase({
    label: 'building permit refused by silence',
    typeKey: 'BP',
    state: 'under_review',
    event: 'application_received',
    startOn: '2027-03-02',
  }),
  lapseCase('building permit lapse', 'BP'),
  lapseCase('shoreland lapse', 'SLZ'),
  lapseCase('sign lapse', 'SG'),
  lapseCase('plumbing lapse', 'IP'),
  runOutCase({
    label: 'subdivision hearing notice',
    typeKey: 'SUB',
    state: 'submitted',
    event: 'acceptance_meeting_set',
    startOn: '2027-04-14',
  }),
  runOutCase({
    label: 'variance unrecorded',
    typeKey: 'VAR',
    state: 'decided',
    event: 'final_written_approval',
    startOn: '2027-04-15',
  }),
  runOutCase({
    label: 'variance vote',
    typeKey: 'VAR',
    state: 'decided',
    event: 'board_vote',
    startOn: '2027-04-15',
    decisionFacts: { outcome: 'approved' },
  }),
  runOutCase({
    label: 'variance reconsidered',
    typeKey: 'VAR',
    state: 'decided',
    event: 'rehearing_vote',
    startOn: '2027-05-06',
    decisionFacts: { outcome: 'rehearing_granted' },
  }),
  finalApprovalCase('variance after planning board', 'VAR', {
    finalReviewBoard: 'planning_board',
  }),
  finalApprovalCase('site plan final approval', 'SPR'),
  runOutCase({
    label: 'site plan denied',
    typeKey: 'SPR',
    state: 'decided',
    event: 'board_vote',
    startOn: '2027-05-12',
    decisionFacts: { outcome: 'denied' },
  }),
]
