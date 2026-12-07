import type { ClockGroup, HoldKind, LinkKind } from '@/features/packs/schema'

const SUSPENDED_BY_APPEAL = 'Suspended by appeal (RSA 676:6)'

export const NH_CLOCK_GROUPS: ClockGroup[] = [
  {
    key: 'nh.exercise',
    label: 'Time to exercise an approval',
    rules: [
      'nh.zba.exercise',
      'town.bp.expiration',
      'town.registration.expiration',
      'town.temporary.expiration',
    ],
  },
]

export const NH_HOLD_KINDS: HoldKind[] = [
  {
    key: 'nh.appeal_suspension',
    label: SUSPENDED_BY_APPEAL,
    statusLabel: SUSPENDED_BY_APPEAL,
    portalStatusLabel: SUSPENDED_BY_APPEAL,
    pausesClockGroups: ['nh.exercise'],
    onPlace: [{ type: 'cancel_open_inspections', reason: 'permit_suspended' }],
    onRelease: [{ type: 'restore_review_period' }],
    admitsAppeals: false,
    citation: { label: 'RSA 676:6', url: 'https://gc.nh.gov/rsa/html/LXIV/676/676-6.htm' },
  },
]

export const NH_RELIES_ON_VARIANCE = 'nh.relies_on_variance'

export const NH_LINK_KINDS: LinkKind[] = [
  {
    key: 'nh.appeal_of',
    label: 'Appeal of',
    shape: 'child',
    from: 'appeal',
    to: 'application',
    targetsMove: true,
    mayReopen: true,
    unmetText: `${SUSPENDED_BY_APPEAL}. Resolve the appeal first.`,
  },
  { key: 'nh.heard_as', label: 'Heard as', shape: 'heard_as', from: 'appeal', to: 'application' },
  {
    key: NH_RELIES_ON_VARIANCE,
    label: 'Relies on a variance',
    shape: 'prerequisite',
    from: 'application',
    to: 'application',
  },
]
