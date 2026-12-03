import type { ChoiceOption, OnOffOption } from '@/features/packs/schema'

const MAP_ACT = { label: 'Vellmora Permit Act 40', url: 'https://laws.example/vellmora/permit-act' }

export const XX_MA_REGIME_OPTION: ChoiceOption = {
  kind: 'choice',
  key: 'map_amendment_regime',
  label: 'How the council takes up a map amendment',
  citation: MAP_ACT,
  choices: [
    { key: 'krs_100_211', label: 'The council acts within 90 days of the recommendation' },
    { key: 'krs_100_2111', label: 'The recommendation is final unless review is asked for' },
  ],
  none: null,
  default: 'krs_100_211',
  gates: { classifications: ['xx.map_amendment'], provisionKinds: [] },
}

export const XX_MA_POST_REQUEST_OPTION: OnOffOption = {
  kind: 'on_off',
  key: 'map_amendment_post_request_deadline',
  label: 'The town ordinance sets a deadline for the council after a review request',
  citation: MAP_ACT,
  default: false,
  gates: { classifications: [], provisionKinds: [] },
}

export const XX_MA_RESUBMISSION_BAR_OPTION: OnOffOption = {
  kind: 'on_off',
  key: 'map_amendment_resubmission_bar',
  label: 'The town ordinance bars an identical map amendment after a denial',
  citation: MAP_ACT,
  default: false,
  gates: { classifications: [], provisionKinds: [] },
}

export const XX_MA_OPTIONS = [
  XX_MA_REGIME_OPTION,
  XX_MA_POST_REQUEST_OPTION,
  XX_MA_RESUBMISSION_BAR_OPTION,
]
