import type { ClockGroup, HoldKind } from '@/features/packs/schema'

export const ME_CLOCK_GROUPS: ClockGroup[] = [
  {
    key: 'me.exercise',
    label: 'Time to exercise an approval',
    rules: [
      'town.bp.expiration',
      'town.slz.expiration',
      'town.permit.expiration',
      'me.plumbing.validity',
    ],
  },
]

export const ME_HOLD_KINDS: HoldKind[] = [
  {
    key: 'me.development_hold',
    label: 'Suspended',
    statusLabel: 'Suspended',
    portalStatusLabel: 'Suspended',
    pausesClockGroups: ['me.exercise'],
    onPlace: [{ type: 'cancel_open_inspections', reason: 'permit_suspended' }],
    onRelease: [{ type: 'restore_review_period' }],
    admitsAppeals: true,
  },
]
