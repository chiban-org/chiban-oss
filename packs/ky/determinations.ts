import { KY_STATUTE_IDS, krs } from '@packs/ky/urls'
import type { Determination } from '@/features/packs/schema'

export const KY_ADJOINS_OTHER_JURISDICTION = 'ky.adjoins_other_jurisdiction'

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
]
