import type { BoardType } from '@/features/packs/schema'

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
]
