import type { ChoiceOption, LocalOption, OnOffOption } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from './urls'

const MAP_AMENDMENT = 'ky.map_amendment'

export const KY_MA_REGIME_OPTION: ChoiceOption = {
  kind: 'choice',
  key: 'map_amendment_regime',
  label: 'How the legislative body takes up a map amendment',
  citation: { label: 'KRS 100.2111', url: krs(KY_STATUTE_IDS.krs1002111) },
  choices: [
    {
      key: 'krs_100_211',
      label: 'The legislative body acts within 90 days of the recommendation (KRS 100.211)',
    },
    {
      key: 'krs_100_2111',
      label: 'The recommendation is final unless review is asked for within 21 days (KRS 100.2111)',
    },
  ],
  none: null,
  default: 'krs_100_211',
  gates: { classifications: [MAP_AMENDMENT], provisionKinds: [] },
}

export const KY_COMMISSION_DAYS_OPTION: ChoiceOption = {
  kind: 'choice',
  key: 'commission_recommendation_days',
  label: 'Days the planning commission has to recommend on a map amendment',
  citation: { label: 'KRS 100.211(2)(e)', url: krs(KY_STATUTE_IDS.krs100211) },
  choices: [
    { key: '60', label: '60 days' },
    { key: '90', label: '90 days' },
    { key: '120', label: '120 days' },
  ],
  none: null,
  default: '60',
  gates: { classifications: [MAP_AMENDMENT], provisionKinds: [] },
}

export const KY_MA_POST_REQUEST_OPTION: OnOffOption = {
  kind: 'on_off',
  key: 'map_amendment_post_request_deadline',
  label: 'The ordinance sets a deadline for the legislative body after a review request',
  citation: { label: 'KRS 100.2111', url: krs(KY_STATUTE_IDS.krs1002111) },
  help: "KRS 100.2111 sets no deadline for the legislative body after a request. Turn this on only if the town's ordinance sets one.",
  default: false,
  gates: { classifications: [], provisionKinds: [] },
}

export const KY_MA_RESUBMISSION_BAR_OPTION: OnOffOption = {
  kind: 'on_off',
  key: 'map_amendment_resubmission_bar',
  label: 'The ordinance bars a substantially identical map amendment after a denial',
  citation: { label: 'KRS 100.213(2)', url: krs(KY_STATUTE_IDS.krs100213) },
  default: false,
  gates: { classifications: [], provisionKinds: [] },
}

export const KY_MA_OPTIONS: LocalOption[] = [
  KY_MA_REGIME_OPTION,
  KY_COMMISSION_DAYS_OPTION,
  KY_MA_POST_REQUEST_OPTION,
  KY_MA_RESUBMISSION_BAR_OPTION,
]
