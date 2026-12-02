import { ME_SUBDIVISION_SOURCE_WATER_CASE } from '@packs/me/scenarios/boardCases'
import { NH_SITE_PLAN_WATER_CASE, NH_VARIANCE_REGIONAL_CASE } from '@packs/nh/scenarios/boardCases'
import type { ScenarioBoardCase } from '@/features/packs/schema'
import { NOT_APPLICABLE, perPack } from '@/test/packSuite/perPack'
import type { ResolvedSource } from '@/test/packSuite/resolvedRecipients'

export interface ResolvedNoticeCase {
  readonly label: string
  readonly board: ScenarioBoardCase
  readonly source: ResolvedSource
  readonly shown: readonly string[]
  readonly absent: readonly string[]
}

const NO_MUNICIPALITIES: ResolvedSource = {
  affectedMunicipalityKeys: [],
  listedMunicipalities: [],
}

const NH_SITE_PLAN_DES_NOT_WITHIN: ScenarioBoardCase = {
  ...NH_SITE_PLAN_WATER_CASE,
  determinations: [
    { key: 'nh.regional_impact', answer: 'no', supplierKey: null },
    { key: 'nh.des_proximity', answer: 'not_within', supplierKey: null },
  ],
}

const ME_SUBDIVISION_NOT_IN_SOURCE_WATER: ScenarioBoardCase = {
  ...ME_SUBDIVISION_SOURCE_WATER_CASE,
  determinations: [{ key: 'me.source_water', answer: 'not_within', supplierKey: null }],
}

export const RESOLVED_NOTICE_CASES = perPack<readonly ResolvedNoticeCase[]>(
  'RESOLVED_NOTICE_CASES',
  [
    [
      'nh',
      [
        {
          label: 'resolved site plan near water with regional impact',
          board: NH_SITE_PLAN_WATER_CASE,
          source: {
            affectedMunicipalityKeys: ['pine_river', 'dunmore'],
            listedMunicipalities: [],
          },
          shown: [
            'Alder Valley Regional Planning Commission',
            'Town of Dunmore',
            'Town of Pine River',
            'NH Department of Environmental Services',
          ],
          absent: [],
        },
        {
          label: 'resolved variance with regional impact',
          board: NH_VARIANCE_REGIONAL_CASE,
          source: { affectedMunicipalityKeys: ['pine_river'], listedMunicipalities: [] },
          shown: ['Alder Valley Regional Planning Commission', 'Town of Pine River'],
          absent: ['Town of Dunmore', 'NH Department of Environmental Services'],
        },
        {
          label: 'resolved site plan near water outside the DES distance and no regional impact',
          board: NH_SITE_PLAN_DES_NOT_WITHIN,
          source: NO_MUNICIPALITIES,
          shown: [],
          absent: [
            'NH Department of Environmental Services',
            'Alder Valley Regional Planning Commission',
            'Town of Pine River',
          ],
        },
      ],
    ],
    [
      'me',
      [
        {
          label: 'resolved subdivision in a source water area',
          board: ME_SUBDIVISION_SOURCE_WATER_CASE,
          source: {
            affectedMunicipalityKeys: [],
            listedMunicipalities: [{ key: 'pine_river', relation: 'abutting' }],
          },
          shown: [
            'Fernhollow Water District',
            'Pine River Town Clerk',
            'Pine River Planning Board',
          ],
          absent: [],
        },
        {
          label: 'resolved subdivision outside a source water area',
          board: ME_SUBDIVISION_NOT_IN_SOURCE_WATER,
          source: {
            affectedMunicipalityKeys: [],
            listedMunicipalities: [{ key: 'pine_river', relation: 'abutting' }],
          },
          shown: ['Pine River Town Clerk', 'Pine River Planning Board'],
          absent: ['Fernhollow Water District', 'Public water supplier'],
        },
      ],
    ],
    ['xx', NOT_APPLICABLE],
    ['ky', NOT_APPLICABLE],
  ],
)
