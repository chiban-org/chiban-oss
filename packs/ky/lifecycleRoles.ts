import type { LifecycleRole, LinkKind } from '@/features/packs/schema'

export const KY_COURT_PETITION_LINK = 'court_petition'

export const KY_LIFECYCLE_ROLES: LifecycleRole[] = [
  { key: 'aggrieved_person', label: 'Aggrieved person' },
]

export const KY_LINK_KINDS: LinkKind[] = [
  {
    key: KY_COURT_PETITION_LINK,
    label: 'Court petition',
    from: 'appeal',
    to: 'application',
    targetsMove: true,
    unmetText: "A court petition is pending. Record the court's ruling first.",
  },
  { key: 'ky.heard_as', label: 'Heard as', shape: 'heard_as', from: 'appeal', to: 'application' },
]
