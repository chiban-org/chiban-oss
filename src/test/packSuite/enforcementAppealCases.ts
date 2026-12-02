import type { ScenarioEnforcementCase } from '@/features/packs/schema'
import { NOT_APPLICABLE, perPack } from '@/test/packSuite/perPack'
import type { CivilDate } from '@/types/civilDate'

const date = (iso: string): CivilDate => iso as CivilDate

export interface EnforcementAppealCase {
  readonly label: string
  readonly provisionKind: ScenarioEnforcementCase['provisionKind']
  readonly serviceCompletedOn: CivilDate
  readonly appellantName: string
  readonly filedOn: CivilDate
  readonly resolvedOn: CivilDate
  readonly outcome: 'upheld' | 'annulled'
  readonly planDates: readonly CivilDate[]
}

const nhAppeal = (outcome: 'upheld' | 'annulled'): EnforcementAppealCase => ({
  label: `zoning order appealed to the board and ${outcome}`,
  provisionKind: 'zoning_ordinance',
  serviceCompletedOn: date('2027-03-01'),
  appellantName: 'Pat Owner',
  filedOn: date('2027-03-05'),
  resolvedOn: date('2027-04-01'),
  outcome,
  planDates: [date('2027-03-05'), date('2027-03-22'), date('2027-04-01'), date('2027-04-02')],
})

export const ENFORCEMENT_APPEAL_CASES = perPack<readonly EnforcementAppealCase[]>(
  'ENFORCEMENT_APPEAL_CASES',
  [
    ['nh', [nhAppeal('upheld'), nhAppeal('annulled')]],
    ['me', NOT_APPLICABLE],
    ['xx', NOT_APPLICABLE],
    ['ky', NOT_APPLICABLE],
  ],
)
