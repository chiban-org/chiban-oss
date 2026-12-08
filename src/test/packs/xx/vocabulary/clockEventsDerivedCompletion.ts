import type { StatePack } from '@/features/packs/schema'
import { XX_REVIEW_PROCESS_KEY } from '../lifecycle'
import { XX_SR_DECISION_KEY } from '../lifecycleRules'
import { XX_DERIVED_RECEIPT } from './clockEventsDerived'

export const XX_REVIEW_COMPLETED = 'xx.review_completed'

const base = XX_DERIVED_RECEIPT.manifest

export const XX_DERIVED_RECEIPT_COMPLETION: StatePack = {
  ...XX_DERIVED_RECEIPT,
  manifest: {
    ...base,
    rules: base.rules.map((r) =>
      r.key === XX_SR_DECISION_KEY && r.kind === 'clock'
        ? { ...r, satisfiedBy: ['decided', XX_REVIEW_COMPLETED] }
        : r,
    ),
    events: [...(base.events ?? []), { key: XX_REVIEW_COMPLETED, label: 'Review completed' }],
    lifecycles: (base.lifecycles ?? []).map((l) =>
      l.key !== XX_REVIEW_PROCESS_KEY
        ? l
        : {
            ...l,
            transitions: [
              ...l.transitions,
              {
                key: 'complete_review',
                label: 'Complete the review',
                from: 'before_land_board',
                action: { type: 'staff_action' },
                actors: ['official'],
                emits: [XX_REVIEW_COMPLETED],
              },
            ],
          },
    ),
  },
}
