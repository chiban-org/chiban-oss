import type { requireTargetMove } from '@/features/lifecycle/kinds/targetPurpose'

export type SeedTarget = Parameters<typeof requireTargetMove>[0]
