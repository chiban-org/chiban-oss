import { KY_STATUTE_IDS, krs } from '@packs/ky/urls'
import type { Determination } from '@/features/packs/schema'

export const KY_ADJOINS_OTHER_JURISDICTION = 'ky.adjoins_other_jurisdiction'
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
