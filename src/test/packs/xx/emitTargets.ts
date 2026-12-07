import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_CHALLENGE_KEY } from './hookKeys'
import { XX_OUTCOME_ON_PARENT, XX_RULED } from './outcomeOnParent'

export const XX_HEARD_WITH = 'xx.heard_with'

const ruling = (key: string, emit: Record<string, unknown>): LifecycleTransition => ({
  key,
  label: 'Rule on the motion',
  from: 'filed',
  action: { type: 'staff_action', outcomes: ['rehearing_granted', 'rehearing_denied'] },
  actors: ['court'],
  effects: [{ type: 'emit_on_parent', event: XX_RULED, ...emit }],
})

const RULINGS = [
  ruling('rule_on_denial', { outcomes: ['rehearing_denied'] }),
  ruling('rule_heard_with', { link: XX_HEARD_WITH }),
]

const m = XX_OUTCOME_ON_PARENT.manifest

export const XX_EMIT_TARGETS: StatePack = {
  ...XX_OUTCOME_ON_PARENT,
  manifest: {
    ...m,
    linkKinds: [
      ...(m.linkKinds ?? []),
      {
        key: XX_HEARD_WITH,
        label: 'Heard with',
        shape: 'prerequisite',
        from: 'application',
        to: 'application',
      },
    ],
    lifecycles: (m.lifecycles ?? []).map((l) =>
      l.key === XX_CHALLENGE_KEY ? { ...l, transitions: [...l.transitions, ...RULINGS] } : l,
    ),
  },
}
