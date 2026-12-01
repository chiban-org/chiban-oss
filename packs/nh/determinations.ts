import { RSA_36_57_URL, RSA_676_4 } from '@packs/nh/rules/boardUrls'
import type { AgencyRecipient, Determination } from '@/features/packs/schema'

export const NH_DETERMINATIONS: Determination[] = [
  {
    key: 'nh.regional_impact',
    label: 'Regional impact',
    recordPrompt: 'Record the regional impact determination',
    recordedMessage: 'Regional impact determination recorded.',
    missingText: 'Regional impact has not been determined.',
    activityPhrase: 'Decided whether the project has regional impact',
    citation: { label: 'RSA 36:57 I', url: RSA_36_57_URL },
    answers: [
      {
        key: 'yes',
        label: 'Potential regional impact',
        recordedText: 'Regional impact: yes',
        satisfies: true,
        requires: null,
      },
      {
        key: 'no',
        label: 'No regional impact',
        recordedText: 'Regional impact: no',
        satisfies: false,
        requires: null,
      },
      {
        key: 'previously_determined',
        label: 'Previously determined by another board',
        recordedText: 'Regional impact: previously determined by another board',
        satisfies: false,
        requires: 'reference',
      },
    ],
  },
  {
    key: 'nh.des_proximity',
    label: 'Determination',
    recordPrompt: 'Record the NH DES determination',
    recordedMessage: 'Determination recorded.',
    missingText: 'The NH DES determination has not been recorded.',
    activityPhrase: 'Recorded the NH DES determination',
    citation: { label: 'RSA 676:4 I(d)(2)', url: RSA_676_4 },
    answers: [
      {
        key: 'within_500ft',
        label: 'Within the distance, send notice to NH DES',
        recordedText: 'Within the distance of a water body: NH DES receives notice',
        satisfies: true,
        requires: null,
      },
      {
        key: 'not_within',
        label: 'Not within the distance',
        recordedText: 'Not within the distance of a water body',
        satisfies: false,
        requires: 'reason_unless_suggested',
      },
      {
        key: 'not_applicable',
        label: 'The notice does not apply',
        recordedText: 'The notice to NH DES does not apply',
        satisfies: false,
        requires: 'reason',
      },
    ],
  },
]

export const NH_AGENCY_RECIPIENTS: AgencyRecipient[] = [
  { key: 'nh_des', label: 'NH Department of Environmental Services', shortLabel: 'NH DES' },
]
