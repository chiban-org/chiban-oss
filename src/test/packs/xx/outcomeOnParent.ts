import type { ClockRule, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_CHALLENGE_KEY } from './hookKeys'
import { XX_HOOK_PACK } from './hookLifecycle'
import { XX_SR_CITATION } from './lifecycleRules'

export const XX_AFTER_RULING_KEY = 'xx.after_ruling'
export const XX_RULED = 'xx.ruled'

const AFTER_RULING: ClockRule = {
  kind: 'clock',
  version: 1,
  key: XX_AFTER_RULING_KEY,
  label: 'Window after a ruling',
  citation: XX_SR_CITATION,
  direction: 'after',
  overridePolicy: { policy: 'fixed' },
  clockType: 'filing_window',
  whose: 'third_party',
  startEvent: XX_RULED,
  length: { unit: 'days', value: 30 },
  consequence: { kind: 'none_stated', text: 'A petition filed after this date is late.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  onlyWhen: { fact: 'outcome', in: ['rehearing_denied'] },
}

const RULE: LifecycleTransition = {
  key: 'rule',
  label: 'Rule on the motion',
  from: 'filed',
  action: { type: 'staff_action', outcomes: ['rehearing_granted', 'rehearing_denied'] },
  actors: ['court'],
  effects: [{ type: 'emit_on_parent', event: XX_RULED }],
}

const m = XX_HOOK_PACK.manifest
const RULES = [...m.rules, AFTER_RULING]

export const XX_OUTCOME_ON_PARENT: StatePack = {
  ...XX_HOOK_PACK,
  manifest: {
    ...m,
    rules: RULES,
    events: [...(m.events ?? []), { key: XX_RULED, label: 'Ruled on the motion' }],
    lifecycles: (m.lifecycles ?? []).map((l) =>
      l.key === XX_CHALLENGE_KEY ? { ...l, transitions: [...l.transitions, RULE] } : l,
    ),
  },
  ruleAreas: [{ title: 'All rules', rules: RULES }],
}
