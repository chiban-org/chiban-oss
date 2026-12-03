import type { AgencyRecipient } from '@/features/packs/schema'

export const KY_ADMINISTRATIVE_OFFICIAL_ROLE = 'administrative_official'

export const KY_AGENCY_RECIPIENTS: AgencyRecipient[] = [
  {
    key: KY_ADMINISTRATIVE_OFFICIAL_ROLE,
    label: 'Administrative official',
    shortLabel: 'Administrative official',
    scope: 'local',
  },
]
