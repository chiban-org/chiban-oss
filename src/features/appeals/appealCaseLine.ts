import type { appeals } from '@/db/schema'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'

type AppealRow = Pick<
  typeof appeals.$inferSelect,
  'lifecycleKey' | 'lifecycleVersion' | 'state' | 'stateCategory'
>

export interface AppealCaseLine {
  stateLabel: string
  resolvable: boolean
}

const RESOLVING_PURPOSES: readonly string[] = ['uphold', 'overturn']
const ENDED: readonly string[] = TERMINAL_CATEGORIES

export function appealCaseLine(
  row: Pick<AppealRow, 'lifecycleKey' | 'lifecycleVersion' | 'state' | 'stateCategory'>,
): AppealCaseLine | null {
  if (row.lifecycleKey == null || row.lifecycleVersion == null || row.state == null) return null
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const ended = ENDED.includes(row.stateCategory ?? '')
  return {
    stateLabel: lifecycle.states.find((s) => s.key === row.state)?.label ?? row.state,
    resolvable:
      !ended && lifecycle.transitions.some((t) => RESOLVING_PURPOSES.includes(t.purpose ?? '')),
  }
}
