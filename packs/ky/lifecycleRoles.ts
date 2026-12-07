import type { LifecycleRole, LinkKind } from '@/features/packs/schema'

export const KY_APPEAL_OF = 'ky.appeal_of'

export const KY_LIFECYCLE_ROLES: LifecycleRole[] = [
  { key: 'aggrieved_person', label: 'Aggrieved person' },
]

export const KY_LINK_KINDS: LinkKind[] = [
  {
    key: KY_APPEAL_OF,
    label: 'Court petition',
    shape: 'child',
    from: 'appeal',
    to: 'application',
    targetsMove: true,
    mayReopen: true,
    unmetText: "A court petition is pending. Record the court's ruling first.",
  },
  { key: 'ky.heard_as', label: 'Heard as', shape: 'heard_as', from: 'appeal', to: 'application' },
]
