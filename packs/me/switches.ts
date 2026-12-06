import type { PackSwitch } from '@/features/packs/schema'
import { ME_DIRECT_ISSUE_SWITCH } from './lifecycles/shared'

export const ME_SWITCHES: PackSwitch[] = [
  { key: ME_DIRECT_ISSUE_SWITCH, label: 'Issue at the counter without review', default: false },
]
