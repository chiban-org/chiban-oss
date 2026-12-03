import type { CoreState } from '@/features/applications/states'
import type { ScenarioDecisionFacts, ScenarioRunOutCase, StartEvent } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { KY_MA_RUN_OUT_CASES } from './mapAmendmentCases'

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

export const KY_RUN_OUT_CASES: readonly ScenarioRunOutCase[] = [
  runOutCase({
    label: 'preliminary plat decision overdue',
    typeKey: 'PP',
    state: 'under_review',
    event: 'application_received',
    startOn: '2027-01-26',
  }),
  runOutCase({
    label: 'administrative appeal decision overdue',
    typeKey: 'AA',
    state: 'under_review',
    event: 'application_received',
    startOn: '2027-02-09',
  }),
  runOutCase({
    label: 'appeal of an administrative decision to the board',
    typeKey: 'AA',
    state: 'decided',
    event: 'administrative_decision',
    startOn: '2027-02-05',
  }),
  runOutCase({
    label: 'Board of Adjustment vote',
    typeKey: 'VAR',
    state: 'decided',
    event: 'board_vote',
    startOn: '2027-04-13',
    decisionFacts: { outcome: 'approved' },
  }),
  ...KY_MA_RUN_OUT_CASES,
]
