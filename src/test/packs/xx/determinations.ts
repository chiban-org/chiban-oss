import type { AgencyRecipient, BoardType, Determination } from '@/features/packs/schema'

export const XX_DETERMINATIONS: Determination[] = [
  {
    key: 'xx.wetland_buffer',
    label: 'Wetland buffer',
    recordPrompt: 'Record the wetland buffer determination',
    recordedMessage: 'Wetland buffer determination recorded.',
    missingText: 'The wetland buffer determination has not been recorded.',
    activityPhrase: 'Recorded the wetland buffer determination',
    citation: { label: 'Vellmora Land Act 14', url: 'https://laws.example/vellmora/land-act' },
    answers: [
      {
        key: 'inside',
        label: 'Inside the wetland buffer',
        recordedText: 'The parcel is inside the wetland buffer.',
        satisfies: true,
        requires: null,
      },
      {
        key: 'outside',
        label: 'Outside the wetland buffer',
        recordedText: 'The parcel is outside the wetland buffer.',
        satisfies: false,
        requires: null,
      },
    ],
  },
]

export const XX_AGENCY_RECIPIENTS: AgencyRecipient[] = [
  { key: 'water_office', label: 'Vellmora Water Office', shortLabel: 'Water Office' },
]

export const XX_BOARD_TYPES: BoardType[] = [
  {
    key: 'land_board',
    function: 'planning',
    article: 'a',
    label: 'Vellmora Land Board',
    defaultShortName: 'Land Board',
    shortLabel: 'Land Board',
    abbreviation: 'Land Board',
    description: 'Fictional.',
  },
  {
    key: 'review_panel',
    function: 'appeals',
    article: 'a',
    label: 'Vellmora Review Panel',
    defaultShortName: 'Review Panel',
    shortLabel: 'Review Panel',
    abbreviation: 'Review Panel',
    description: 'Fictional.',
  },
  {
    key: 'tree_council',
    function: 'advisory',
    article: 'a',
    label: 'Vellmora Tree Council',
    defaultShortName: 'Tree Council',
    shortLabel: 'Tree Council',
    abbreviation: 'Tree Council',
    description: 'Fictional.',
  },
]
