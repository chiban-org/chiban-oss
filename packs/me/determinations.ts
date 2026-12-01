import { ME_URLS } from '@packs/me/rules/urls'
import type { AgencyRecipient, Determination } from '@/features/packs/schema'

export const ME_DETERMINATIONS: Determination[] = [
  {
    key: 'me.source_water',
    label: 'Source water protection area',
    recordPrompt: null,
    recordedMessage:
      'Source water protection area determination recorded. Draw and issue a new list.',
    missingText: 'The source water protection area determination has not been recorded.',
    activityPhrase: 'Recorded the source water protection area determination',
    citation: { label: '30-A MRSA §4403(3)(A)', url: ME_URLS.title30Asec4403 },
    answers: [
      {
        key: 'within',
        label: 'Within a source water protection area',
        recordedText: 'The project is within a source water protection area.',
        satisfies: true,
        requires: 'supplier',
      },
      {
        key: 'not_within',
        label: 'Not within a source water protection area',
        recordedText: 'The project is not within a source water protection area.',
        satisfies: false,
        requires: null,
      },
    ],
  },
]

export const ME_AGENCY_RECIPIENTS: AgencyRecipient[] = [
  {
    key: 'me_dep',
    label: 'Maine Department of Environmental Protection',
    shortLabel: 'Maine DEP',
  },
]
