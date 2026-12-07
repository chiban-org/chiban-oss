import type { ClockRule, Lifecycle, LinkKind, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_SR_CITATION } from './lifecycleRules'
import { xxPackWith } from './variants'

export const XX_TOWN_SMOKE_KEY = 'xx.town_smoke'
export const XX_SMOKE_PUBLISHED = 'xx.smoke_published'
export const XX_SMOKE_WINDOW_KEY = 'xx.smoke.window'
export const XX_SMOKE_REACH = 'xx.smoke_reach'

const SMOKE_WINDOW: ClockRule = {
  kind: 'clock',
  key: XX_SMOKE_WINDOW_KEY,
  version: 1,
  label: 'Comment window after publication',
  citation: XX_SR_CITATION,
  clockType: 'filing_window',
  whose: 'third_party',
  startEvent: XX_SMOKE_PUBLISHED,
  length: { unit: 'days', value: 30 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

export const XX_TOWN_SMOKE: Lifecycle = {
  key: XX_TOWN_SMOKE_KEY,
  version: 1,
  caseKind: 'town_case',
  initial: 'opened',
  clockRules: [XX_SMOKE_WINDOW_KEY],
  states: [
    { key: 'opened', label: 'Opened', category: 'intake' },
    { key: 'noticed', label: 'Noticed', category: 'open' },
    { key: 'closed', label: 'Closed', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'publish',
      label: 'Publish the notice',
      from: 'opened',
      to: 'noticed',
      action: { type: 'staff_action' },
      actors: ['official'],
      emits: [XX_SMOKE_PUBLISHED],
    },
    {
      key: 'close',
      label: 'Close',
      from: 'noticed',
      to: 'closed',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
  ],
}

const SMOKE_REACH: LinkKind = {
  key: XX_SMOKE_REACH,
  label: 'Reached by the town case',
  shape: 'town',
  from: 'town_case',
  to: 'application',
}

const base = XX_PACK.manifest
const RULES = [...base.rules, SMOKE_WINDOW]

export const XX_TOWN_SMOKE_PACK: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    events: [...(base.events ?? []), { key: XX_SMOKE_PUBLISHED, label: 'Notice published' }],
    lifecycles: [...(base.lifecycles ?? []), XX_TOWN_SMOKE],
    linkKinds: [...(base.linkKinds ?? []), SMOKE_REACH],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
