import type { Tx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { effectiveBindings } from '@/features/config/bindings'
import type { Pack } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'

function latestVersions(rules: readonly ClockRule[]): ClockRule[] {
  const best = new Map<string, ClockRule>()
  for (const r of rules) {
    const held = best.get(r.key)
    if (held === undefined || r.version > held.version) best.set(r.key, r)
  }
  return [...best.values()]
}

export async function boundClockRules(
  tx: Tx,
  applicationId: string,
  pack: Pack,
  signal: AbortSignal,
): Promise<ClockRule[]> {
  const app = await loadApplicationContext(tx, applicationId, signal)
  if (app === null) return []
  const bound = new Set(effectiveBindings(app.typeBody, pack))
  return latestVersions(
    pack.rules.filter((r): r is ClockRule => r.kind === 'clock' && bound.has(r.key)),
  )
}
