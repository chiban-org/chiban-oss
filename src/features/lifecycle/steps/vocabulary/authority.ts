import { evaluateCondition } from '@/features/lifecycle/facts/evaluate'
import type { FactContext } from '@/features/lifecycle/facts/types'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleState } from '@/features/packs/schema/lifecycle'
import { words } from '@/lib/words'

export function resolveAuthority(state: LifecycleState, ctx: FactContext): string | null {
  const by = state.authorityBy
  if (by === undefined) return state.authority ?? null
  return by.cases.find((c) => evaluateCondition(ctx, c.when))?.authority ?? by.otherwise
}

export function authorityLabel(key: string): string {
  const pack = loadPack()
  return (
    pack.boardTypes.find((b) => b.key === key)?.label ??
    (pack.lifecycleRoles ?? []).find((r) => r.key === key)?.label ??
    (pack.authoritySlots ?? []).find((s) => s.key === key)?.label ??
    words(key)
  )
}
