import { NH_DIRECT_ISSUE_SWITCH } from '@packs/nh/lifecycles/shared'
import type { PackSwitch } from '@/features/packs/schema'

export const NH_SWITCHES: PackSwitch[] = [
  { key: NH_DIRECT_ISSUE_SWITCH, label: 'Issue at the counter without review', default: false },
]
