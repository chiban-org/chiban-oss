import type { HoldKind, Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_BP_VALIDITY, XX_BP_VALIDITY_KEY } from './eventRules'
import { XX_PACK } from './index'
import { XX_PERMIT_KEY } from './permitLifecycle'
import { xxPackWith } from './variants'

export const XX_PERMIT_SUSPENSION = 'xx.permit_suspension'

export const XX_PERMIT_SUSPENSION_KIND: HoldKind = {
  key: XX_PERMIT_SUSPENSION,
  label: 'Suspended',
  statusLabel: 'Suspended',
  pausesClocks: [XX_BP_VALIDITY_KEY],
  onPlace: [{ type: 'cancel_open_inspections', reason: 'permit_suspended' }],
  onRelease: [{ type: 'restore_review_period' }],
}

const STATE_SUSPENSION_MOVES = new Set(['suspend', 'resume', 'close_suspended'])

const HOLD_MOVES: LifecycleTransition[] = [
  {
    key: 'suspend_by_hold',
    label: 'Suspend',
    from: 'issued',
    action: { type: 'staff_action' },
    actors: ['official'],
    effects: [{ type: 'place_hold', holdKind: XX_PERMIT_SUSPENSION, target: 'self' }],
  },
  {
    key: 'lift_suspension',
    label: 'Lift the suspension',
    from: 'issued',
    action: { type: 'staff_action' },
    actors: ['official'],
    effects: [{ type: 'release_hold', holdKind: XX_PERMIT_SUSPENSION, target: 'self' }],
  },
]

function withoutSuspendedState(lifecycle: Lifecycle): Lifecycle {
  return {
    ...lifecycle,
    states: lifecycle.states.filter((s) => s.key !== 'suspended'),
    transitions: [
      ...lifecycle.transitions
        .filter((t) => !STATE_SUSPENSION_MOVES.has(t.key))
        .map((t) => (t.key === 'revoke' ? { ...t, from: 'issued' } : t)),
      ...HOLD_MOVES,
    ],
  }
}

const RULES = [...XX_PACK.manifest.rules, XX_BP_VALIDITY]

export const XX_SUSPENSION_HOLD_PACK: StatePack = xxPackWith({
  roles: { holds: { appealSuspension: XX_PERMIT_SUSPENSION, enforcementSuspension: null } },
  manifest: {
    rules: RULES,
    lifecycles: (XX_PACK.manifest.lifecycles ?? []).map((l) =>
      l.key === XX_PERMIT_KEY ? withoutSuspendedState(l) : l,
    ),
    holdKinds: [...(XX_PACK.manifest.holdKinds ?? []), XX_PERMIT_SUSPENSION_KIND],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
