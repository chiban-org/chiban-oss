import type { CoreState } from '@/features/applications/states'
import type { ScenarioRunOutCase } from '@/features/packs/schema'
import { NOT_APPLICABLE, perPack } from '@/test/packSuite/perPack'
import type { CivilDate } from '@/types/civilDate'

const date = (iso: string): CivilDate => iso as CivilDate

export interface OperationOfLawCase {
  readonly label: string
  readonly state: CoreState
  readonly noticeMailedOn: CivilDate | null
}

export interface OperationOfLawPlan {
  readonly typeKey: string
  readonly startEvent: ScenarioRunOutCase['event']
  readonly startOn: CivilDate
  readonly cases: readonly OperationOfLawCase[]
}

export const OPERATION_OF_LAW_PLANS = perPack<OperationOfLawPlan>('OPERATION_OF_LAW_PLANS', [
  [
    'me',
    {
      typeKey: 'BP',
      startEvent: 'application_received',
      startOn: date('2027-03-02'),
      cases: [
        { label: 'refused by silence', state: 'under_review', noticeMailedOn: null },
        { label: 'notice recorded in time', state: 'decided', noticeMailedOn: date('2027-03-30') },
      ],
    },
  ],
  ['nh', NOT_APPLICABLE],
  ['xx', NOT_APPLICABLE],
  ['ky', NOT_APPLICABLE],
])
