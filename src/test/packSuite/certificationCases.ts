import { NOT_APPLICABLE, perPack } from '@/test/packSuite/perPack'
import type { CivilDate } from '@/types/civilDate'

const date = (iso: string): CivilDate => iso as CivilDate

export interface CertificationRequest {
  readonly requestedOn: CivilDate
  readonly outcome: 'pending' | 'certified' | 'refused'
  readonly decidedOn?: CivilDate
}

export interface CertificationCase {
  readonly label: string
  readonly requests: readonly CertificationRequest[]
}

export interface CertificationPlan {
  readonly baseRunOutLabel: string
  readonly cases: readonly CertificationCase[]
}

export const CERTIFICATION_PLANS = perPack<CertificationPlan>('CERTIFICATION_PLANS', [
  [
    'nh',
    {
      baseRunOutLabel: 'site plan decision, regional impact',
      cases: [
        {
          label: 'certification pending',
          requests: [{ requestedOn: date('2027-07-19'), outcome: 'pending' }],
        },
        {
          label: 'certification certified',
          requests: [
            {
              requestedOn: date('2027-07-19'),
              outcome: 'certified',
              decidedOn: date('2027-07-25'),
            },
          ],
        },
        {
          label: 'certification refused',
          requests: [{ requestedOn: date('2027-07-19'), outcome: 'refused' }],
        },
        {
          label: 'two requests refused then certified',
          requests: [
            { requestedOn: date('2027-07-19'), outcome: 'refused' },
            {
              requestedOn: date('2027-07-26'),
              outcome: 'certified',
              decidedOn: date('2027-07-28'),
            },
          ],
        },
      ],
    },
  ],
  ['me', NOT_APPLICABLE],
  ['xx', NOT_APPLICABLE],
  ['ky', NOT_APPLICABLE],
])
