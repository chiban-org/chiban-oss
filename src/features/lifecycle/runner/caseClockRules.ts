import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import type { Pack } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { latestClockRules } from '@/features/packs/schema/latestClockRules'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import { boundClockRules } from './boundRules'

function lifecycleClockRules(pack: Pack, lifecycle: Lifecycle): ClockRule[] {
  const bound = new Set(lifecycle.clockRules ?? [])
  return latestClockRules(
    pack.rules.filter((r): r is ClockRule => r.kind === 'clock' && bound.has(r.key)),
  )
}

export async function caseClockRules(
  tx: DbOrTx,
  ref: CaseRef,
  pack: Pack,
  signal: AbortSignal,
  lifecycle?: Lifecycle,
): Promise<ClockRule[]> {
  if (ref.kind === 'application') return await boundClockRules(tx, ref.id, pack, signal)
  if (lifecycle !== undefined) return lifecycleClockRules(pack, lifecycle)
  const row = await loadCaseRow(tx, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return []
  return lifecycleClockRules(pack, pinnedLifecycle(pack, row.lifecycleKey, row.lifecycleVersion))
}
