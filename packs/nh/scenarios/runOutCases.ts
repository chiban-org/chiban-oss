import type { CoreState } from '@/features/applications/states'
import type {
  ScenarioDecisionFacts,
  ScenarioDetermination,
  ScenarioRunOutCase,
  StartEvent,
} from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

interface RunOutRow {
  label: string
  typeKey: string
  state: CoreState
  event: StartEvent
  startOn: string
  determinations?: readonly ScenarioDetermination[]
  decisionFacts?: ScenarioDecisionFacts
}

function runOutCase(row: RunOutRow): ScenarioRunOutCase {
  return {
    label: row.label,
    typeKey: row.typeKey,
    state: row.state,
    event: row.event,
    startOn: row.startOn as CivilDate,
    determinations: row.determinations ?? [],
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

const regionalImpact = (answer: 'yes' | 'no'): ScenarioDetermination[] => [
  { key: 'nh.regional_impact', answer, supplierKey: null },
]

export const NH_RUN_OUT_CASES: readonly ScenarioRunOutCase[] = [
  runOutCase({
    label: 'regional impact comment',
    typeKey: 'BP',
    state: 'under_review',
    event: 'regional_impact_notice_mailed',
    startOn: '2027-03-02',
  }),
  lapseCase('building permit lapse', 'BP'),
  lapseCase('temporary structure lapse', 'TS'),
  lapseCase('registration lapse', 'AR'),
  runOutCase({
    label: 'variance vote',
    typeKey: 'VAR',
    state: 'decided',
    event: 'board_vote',
    startOn: '2027-04-15',
    decisionFacts: { outcome: 'approved' },
  }),
  runOutCase({
    label: 'variance rehearing denied',
    typeKey: 'VAR',
    state: 'decided',
    event: 'rehearing_vote',
    startOn: '2027-05-20',
    decisionFacts: { outcome: 'rehearing_denied' },
  }),
  runOutCase({
    label: 'variance final approval',
    typeKey: 'VAR',
    state: 'decided',
    event: 'final_approval',
    startOn: '2027-04-15',
  }),
  runOutCase({
    label: 'variance filed late',
    typeKey: 'VAR',
    state: 'decided',
    event: 'decision_filed',
    startOn: '2027-04-26',
    decisionFacts: { decisionFiledLate: true },
  }),
  runOutCase({
    label: 'variance hearing notices',
    typeKey: 'VAR',
    state: 'submitted',
    event: 'acceptance_meeting_set',
    startOn: '2027-04-15',
  }),
  runOutCase({
    label: 'site plan acceptance meeting',
    typeKey: 'SPR',
    state: 'submitted',
    event: 'acceptance_meeting_set',
    startOn: '2027-04-14',
  }),
  runOutCase({
    label: 'site plan decision, no regional impact',
    typeKey: 'SPR',
    state: 'under_review',
    event: 'application_accepted',
    startOn: '2027-04-14',
    determinations: regionalImpact('no'),
  }),
  runOutCase({
    label: 'site plan decision, regional impact',
    typeKey: 'SPR',
    state: 'under_review',
    event: 'application_accepted',
    startOn: '2027-04-14',
    determinations: regionalImpact('yes'),
  }),
  runOutCase({
    label: 'site plan vote',
    typeKey: 'SPR',
    state: 'decided',
    event: 'board_vote',
    startOn: '2027-05-12',
    decisionFacts: { outcome: 'approved' },
  }),
  runOutCase({
    label: 'site plan after rehearing',
    typeKey: 'SPR',
    state: 'decided',
    event: 'rehearing_vote',
    startOn: '2027-06-09',
  }),
]
