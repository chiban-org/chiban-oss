import { KY_STATUTE_IDS, krs } from '@packs/ky/urls'
import type { Determination } from '@/features/packs/schema'

export const KY_ADJOINS_OTHER_JURISDICTION = 'ky.adjoins_other_jurisdiction'
export const KY_RESIDENTIAL_DISTRICT = 'ky.residential_district'
export const KY_STATE_PLAN_REVIEW = 'ky.state_plan_review'
export const KY_PLAT_RECORDED = 'ky.plat_recorded'

export const KY_DETERMINATIONS: Determination[] = [
  {
    key: KY_ADJOINS_OTHER_JURISDICTION,
    label: 'Adjoins another planning unit, city or county',
    recordPrompt: null,
    recordedMessage: 'Neighboring jurisdiction determination recorded. Draw and issue a new list.',
    missingText:
      'Whether the property adjoins another planning unit, city or county has not been recorded.',
    activityPhrase: 'Recorded whether the property adjoins another jurisdiction',
    citation: { label: 'KRS 100.212(3)', url: krs(KY_STATUTE_IDS.krs100212) },
    answers: [
      {
        key: 'yes',
        label: 'Adjoins another planning unit, city or county',
        recordedText: 'The property adjoins another planning unit, city or county.',
        satisfies: true,
        requires: null,
      },
      {
        key: 'no',
        label: 'Adjoins no other jurisdiction',
        recordedText: 'The property adjoins no other planning unit, city or county.',
        satisfies: false,
        requires: null,
      },
    ],
  },
  {
    key: KY_RESIDENTIAL_DISTRICT,
    label: 'Within or abutting a residential zoning district',
    recordPrompt: null,
    recordedMessage: 'Residential district determination recorded.',
    missingText:
      'Whether the land is within or abutting a residential zoning district has not been recorded.',
    activityPhrase: 'Recorded whether the land is within or abutting a residential district',
    citation: { label: 'KRS 100.237(6)', url: krs(KY_STATUTE_IDS.krs100237) },
    answers: [
      {
        key: 'within_or_abutting',
        label: 'Within or abutting a residential zoning district',
        recordedText: 'The land is within or abutting a residential zoning district.',
        satisfies: true,
        requires: null,
      },
      {
        key: 'not_near',
        label: 'Neither within nor abutting a residential zoning district',
        recordedText: 'The land is neither within nor abutting a residential zoning district.',
        satisfies: false,
        requires: null,
      },
    ],
  },
  {
    key: KY_STATE_PLAN_REVIEW,
    label: 'State plan review',
    recordPrompt: null,
    recordedMessage: 'Plan review determination recorded.',
    missingText:
      'Whether the state or the local government reviews the plans has not been recorded.',
    activityPhrase: 'Recorded who reviews the plans',
    citation: { label: 'KRS 198B.060(2)', url: krs(KY_STATUTE_IDS.krs198B060) },
    answers: [
      {
        key: 'local_church',
        label: 'Local review: a church of 400 or fewer persons and 6,000 square feet or less',
        recordedText: 'The local government reviews the plans: a church within KRS 198B.060(2).',
        satisfies: false,
        requires: null,
      },
      {
        key: 'local_building',
        label:
          'Local review: no more than 3 stories (not counting attic and basement), 20,000 square feet or less, not educational, institutional or high hazard, not assembly, business or industrial over 100 persons, and not a frozen food locker plant',
        recordedText: 'The local government reviews the plans: a building within KRS 198B.060(2).',
        satisfies: false,
        requires: null,
      },
      {
        key: 'local_by_agreement',
        label:
          "Local review under the town's written agreement with the Department of Housing, Buildings and Construction (KRS 198B.060(2)(c), (5))",
        recordedText:
          'The local government reviews the plans under its written agreement with the Department of Housing, Buildings and Construction.',
        satisfies: false,
        requires: 'reason',
      },
      {
        key: 'state_review',
        label: 'State plan review: the department approves the plans',
        recordedText: 'The Department of Housing, Buildings and Construction approves the plans.',
        satisfies: true,
        requires: 'reference',
      },
    ],
  },
  {
    key: KY_PLAT_RECORDED,
    label: 'Plat recorded with the county clerk',
    recordPrompt: null,
    recordedMessage: 'Plat recording recorded.',
    missingText: 'Whether the plat is recorded with the county clerk has not been recorded.',
    activityPhrase: 'Recorded whether the plat is recorded with the county clerk',
    citation: { label: 'KRS 100.3681(1)', url: krs(KY_STATUTE_IDS.krs1003681) },
    answers: [
      {
        key: 'recorded',
        label: 'Recorded with the county clerk',
        recordedText:
          'The plat is recorded with the county clerk, so no land use restriction certificate is filed for it.',
        satisfies: true,
        requires: null,
      },
      {
        key: 'unrecorded',
        label: 'Not recorded',
        recordedText:
          'The plat is not recorded with the county clerk, so a land use restriction certificate is filed on approval.',
        satisfies: false,
        requires: null,
      },
    ],
  },
]
