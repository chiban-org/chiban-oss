import type { PackScenarios } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { XX_SCENARIOS } from './scenarios'

const date = (iso: string): CivilDate => iso as CivilDate

export const XX_OPERATION_OF_LAW_SCENARIOS: PackScenarios = {
  ...XX_SCENARIOS,
  runOut: [
    ...XX_SCENARIOS.runOut,
    {
      label: 'building permit decision run out',
      typeKey: 'BP',
      state: 'submitted',
      event: 'application_completed',
      startOn: date('2027-03-02'),
      determinations: [],
      decisionFacts: {},
    },
    {
      label: 'variance hearing deadline run out',
      typeKey: 'VAR',
      state: 'submitted',
      event: 'application_received',
      startOn: date('2027-03-02'),
      determinations: [],
      decisionFacts: {},
    },
  ],
}
