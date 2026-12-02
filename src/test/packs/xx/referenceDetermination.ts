import type { Determination, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_REFERENCE_DETERMINATION_KEY = 'xx.state_review'
const VARIANCE_KEY = 'xx.board_variance'

const STATE_REVIEW: Determination = {
  key: XX_REFERENCE_DETERMINATION_KEY,
  label: 'State plan review',
  recordPrompt: 'Record the state plan review',
  recordedMessage: 'State plan review recorded.',
  missingText: 'The state plan review has not been recorded.',
  activityPhrase: 'Recorded the state plan review',
  citation: { label: 'Vellmora Land Act 15', url: 'https://laws.example/vellmora/land-act' },
  answers: [
    {
      key: 'state_approved',
      label: 'The state approved the plans',
      recordedText: 'The state approved the plans.',
      satisfies: true,
      requires: 'reference',
    },
    {
      key: 'not_required',
      label: 'No state review is required',
      recordedText: 'No state review is required.',
      satisfies: false,
      requires: null,
    },
  ],
}

export const XX_REFERENCE_DETERMINATION: StatePack = xxPackWith({
  manifest: {
    determinations: [...XX_PACK.manifest.determinations, STATE_REVIEW],
    classifications: XX_PACK.manifest.classifications.map((c) =>
      c.key === VARIANCE_KEY && c.abutters !== null
        ? {
            ...c,
            abutters: {
              ...c.abutters,
              conditionalRoles: [
                ...c.abutters.conditionalRoles,
                { role: 'abutter_owner', when: XX_REFERENCE_DETERMINATION_KEY },
              ],
            },
          }
        : c,
    ),
  },
})
