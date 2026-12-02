import type { PackScenarios } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { XX_SCENARIOS } from './scenarios'

const dates = (...isos: string[]): CivilDate[] => isos as CivilDate[]

export const XX_CITATION_SCENARIOS: PackScenarios = {
  ...XX_SCENARIOS,
  enforcement: [
    {
      label: 'citation by default',
      provisionKind: 'zoning_ordinance',
      procedure: { kind: 'citation', branch: 'default' },
      planDates: dates('2027-03-05', '2027-03-12', '2027-03-13'),
    },
    {
      label: 'citation upheld at hearing',
      provisionKind: 'other_local_ordinance',
      procedure: { kind: 'citation', branch: 'hearing_upheld' },
      planDates: dates('2027-03-05', '2027-03-30', '2027-04-30'),
    },
  ],
}
