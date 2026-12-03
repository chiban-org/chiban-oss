import type { BoardType } from '@/features/packs/schema'

function advisory(key: string, label: string, description: string): BoardType {
  return {
    key,
    function: 'advisory',
    article: 'a',
    label,
    defaultShortName: label,
    shortLabel: label,
    abbreviation: label,
    description,
  }
}

export const KY_BOARD_TYPES: BoardType[] = [
  {
    key: 'planning_commission',
    function: 'planning',
    article: 'a',
    label: 'Planning Commission',
    defaultShortName: 'Planning Commission',
    shortLabel: 'Planning Commission',
    abbreviation: 'PC',
    description: 'Holds hearings and recommends map amendments; approves subdivision plats.',
  },
  {
    key: 'board_of_adjustment',
    function: 'appeals',
    article: 'a',
    label: 'Board of Adjustment',
    defaultShortName: 'Board of Adjustment',
    shortLabel: 'Board of Adjustment',
    abbreviation: 'BOA',
    description: 'Hears variances, conditional use permits and administrative appeals.',
  },
  {
    key: 'legislative_body',
    function: 'legislative',
    article: 'a',
    label: 'City Council',
    defaultShortName: 'City Council',
    shortLabel: 'City Council',
    abbreviation: 'Council',
    description:
      'Takes final action on map amendments. A county install renames it Fiscal Court in board settings.',
  },
  {
    key: 'code_enforcement_board',
    function: 'enforcement',
    article: 'a',
    label: 'Code Enforcement Board',
    defaultShortName: 'Code Enforcement Board',
    shortLabel: 'Code Enforcement Board',
    abbreviation: 'CEB',
    description: 'Hears contested code enforcement citations under KRS 65.8801 to 65.8839.',
  },
  advisory(
    'historic_district_commission',
    'Historic Preservation Commission',
    'Reviews changes to historic buildings and districts.',
  ),
  advisory(
    'building_code_board_of_appeals',
    'Building Code Appeals Board',
    'Hears appeals of building code decisions where the city or county has set one up.',
  ),
  advisory(
    'conservation_commission',
    'Conservation Commission',
    'Advises on wetlands, open space and conservation land.',
  ),
  advisory(
    'heritage_commission',
    'Heritage Commission',
    'Advises on historic buildings, landmarks and local heritage.',
  ),
  advisory(
    'agricultural_commission',
    'Agricultural Commission',
    'Advises on farmland and agricultural use.',
  ),
  advisory(
    'housing_commission',
    'Housing Commission',
    'Advises on housing needs and affordable housing.',
  ),
  {
    key: 'other',
    function: 'advisory',
    article: 'a',
    label: 'Other board or committee',
    defaultShortName: 'Board',
    shortLabel: 'Board',
    abbreviation: 'Board',
    description: 'Any other city or county body that meets and keeps minutes.',
  },
]
