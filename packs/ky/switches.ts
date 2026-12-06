import type { PackManifest } from '@/features/packs/schema'

export const KY_DIRECT_ISSUE_SWITCH = 'ky.direct_issue'

export const KY_SWITCHES: NonNullable<PackManifest['switches']> = [
  { key: KY_DIRECT_ISSUE_SWITCH, label: 'Issue at the counter without review', default: false },
]
