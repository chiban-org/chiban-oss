import type { PackRule, StatePack } from '@/features/packs/schema'
import { XX_APP_LIFECYCLES } from './appLifecycles'
import { XX_BOARD_LIFECYCLE } from './boardLifecycle'
import { XX_DIRECT_ISSUE_SWITCH, XX_PERMIT_LIFECYCLE } from './permitLifecycle'
import { xxPackWith } from './variants'

export const XX_SWITCHED_MOVE = 'counter_note'
export const XX_SWITCHED_CLOCK = 'xx.ts.counter_window'

const SWITCH_ON = { fact: 'switch' as const, key: XX_DIRECT_ISSUE_SWITCH, is: true }

const SWITCHED_RULE: PackRule = {
  kind: 'clock',
  key: XX_SWITCHED_CLOCK,
  version: 1,
  label: 'Counter review window',
  citation: { label: 'Vellmora Permit Act 15', url: 'https://laws.example/vellmora/15' },
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'issued',
  length: { unit: 'days', value: 10 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  onlyWhen: SWITCH_ON,
  overridePolicy: { policy: 'fixed' },
}

const ALL_RULES = [...XX_APP_LIFECYCLES.manifest.rules, SWITCHED_RULE]

export const XX_TYPE_SWITCH_FACTS: StatePack = xxPackWith({
  manifest: {
    ...XX_APP_LIFECYCLES.manifest,
    rules: ALL_RULES,
    lifecycles: [
      {
        ...XX_PERMIT_LIFECYCLE,
        transitions: [
          ...XX_PERMIT_LIFECYCLE.transitions,
          {
            key: XX_SWITCHED_MOVE,
            label: 'Note a counter review',
            from: 'submitted',
            action: { type: 'staff_action' },
            actors: ['official'],
            when: SWITCH_ON,
          },
        ],
      },
      XX_BOARD_LIFECYCLE,
    ],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: ALL_RULES }] },
})
