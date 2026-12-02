import type { ScenarioValues } from '@/features/packs/schema'
import { NOT_APPLICABLE, perPack } from '@/test/packSuite/perPack'
import type { CivilDate } from '@/types/civilDate'

export interface IntakeBranchCase {
  readonly label: string
  readonly values: ScenarioValues
}

export const INTAKE_BRANCH_DATE = '2027-06-30' as CivilDate

export const INTAKE_BRANCHES = perPack<readonly IntakeBranchCase[]>('INTAKE_BRANCHES', [
  [
    'nh',
    [
      {
        label: 'nonresidential building',
        values: {
          work_type: 'building',
          description: 'Build a boat storage shed at Alder Pond.',
          classification: 'nonresidential',
        },
      },
      {
        label: 'residential building with ten units',
        values: {
          work_type: 'building',
          description: 'Build a ten unit lodge at Alder Pond.',
          classification: 'residential',
          dwelling_units: 10,
        },
      },
      {
        label: 'residential building with eleven units',
        values: {
          work_type: 'building',
          description: 'Build an eleven unit lodge at Alder Pond.',
          classification: 'residential',
          dwelling_units: 11,
        },
      },
    ],
  ],
  ['me', NOT_APPLICABLE],
  ['xx', NOT_APPLICABLE],
  ['ky', NOT_APPLICABLE],
])
