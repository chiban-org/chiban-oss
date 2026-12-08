import type { ClockRule, Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import {
  XX_WETLAND_PREREQUISITE,
  XX_WETLANDS_FOR,
  XX_ZONING_REVIEW_KEY,
} from '../wetlandPrerequisite'

export const XX_CT_DECISION_KEY = 'xx.ct.decision'
export const XX_CT_REVIEW_STARTED = 'xx.ct.review_started'

const ACT_21 = { label: 'Vellmora Permit Act 21', url: 'https://laws.example/vellmora/21' }

const CT_DECISION: ClockRule = {
  kind: 'clock',
  key: XX_CT_DECISION_KEY,
  version: 1,
  label: 'Zoning decision deadline',
  citation: ACT_21,
  clockType: 'action_due',
  whose: 'board',
  startEvent: XX_CT_REVIEW_STARTED,
  length: { unit: 'days', value: 35 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
  bounds: { floor: { link: XX_WETLANDS_FOR, event: 'final_action_taken', plusDays: 35 } },
}

function staffMove(key: string, label: string, emits?: string[]): LifecycleTransition {
  return {
    key,
    label,
    from: 'under_review',
    action: { type: 'staff_action' },
    actors: ['official'],
    ...(emits === undefined ? {} : { emits }),
  }
}

function withZoningMoves(lifecycle: Lifecycle): Lifecycle {
  if (lifecycle.key !== XX_ZONING_REVIEW_KEY) return lifecycle
  return {
    ...lifecycle,
    transitions: [
      ...lifecycle.transitions,
      staffMove('start_zoning_review', 'Start the zoning review', [XX_CT_REVIEW_STARTED]),
      staffMove('log_zoning_note', 'Log a note'),
    ],
  }
}

const base = XX_WETLAND_PREREQUISITE.manifest

export const XX_LINKED_FLOOR: StatePack = {
  ...XX_WETLAND_PREREQUISITE,
  manifest: {
    ...base,
    rules: [...base.rules, CT_DECISION],
    lifecycles: (base.lifecycles ?? []).map(withZoningMoves),
    events: [...(base.events ?? []), { key: XX_CT_REVIEW_STARTED, label: 'Zoning review started' }],
  },
}

export const XX_LINKED_CEILING: StatePack = {
  ...XX_LINKED_FLOOR,
  manifest: {
    ...XX_LINKED_FLOOR.manifest,
    rules: XX_LINKED_FLOOR.manifest.rules.map((r) =>
      r.key === XX_CT_DECISION_KEY && r.kind === 'clock'
        ? {
            ...r,
            bounds: {
              ceiling: { link: XX_WETLANDS_FOR, event: 'final_action_taken', plusDays: 10 },
            },
          }
        : r,
    ),
  },
}
