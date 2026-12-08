import type { DbOrTx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { effectiveBindings } from '@/features/config/bindings'
import type { Pack } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { latestClockRules } from '@/features/packs/schema/latestClockRules'

export async function boundClockRules(
  tx: DbOrTx,
  applicationId: string,
  pack: Pack,
  signal: AbortSignal,
): Promise<ClockRule[]> {
  const app = await loadApplicationContext(tx, applicationId, signal)
  if (app === null) return []
  const bound = new Set(effectiveBindings(app.typeBody, pack))
  return latestClockRules(
    pack.rules.filter((r): r is ClockRule => r.kind === 'clock' && bound.has(r.key)),
  )
}
