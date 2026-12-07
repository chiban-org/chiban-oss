import type { HoldKind, LifecycleTransition } from '@/features/packs/schema'

export const XX_PERMIT_SUSPENSION = 'xx.permit_suspension'

export const XX_BASE_SUSPENSION_KIND: HoldKind = {
  key: XX_PERMIT_SUSPENSION,
  label: 'Suspended',
  statusLabel: 'Suspended',
  onPlace: [{ type: 'cancel_open_inspections', reason: 'permit_suspended' }],
  onRelease: [{ type: 'restore_review_period' }],
}

export const XX_SUSPENSION_HOLD_MOVES: LifecycleTransition[] = [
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

export function withoutBaseSuspension(kinds: readonly HoldKind[]): HoldKind[] {
  return kinds.filter((k) => k.key !== XX_PERMIT_SUSPENSION)
}

export function withBaseSuspension(kinds: readonly HoldKind[]): HoldKind[] {
  return kinds.some((k) => k.key === XX_PERMIT_SUSPENSION)
    ? [...kinds]
    : [...kinds, XX_BASE_SUSPENSION_KIND]
}
