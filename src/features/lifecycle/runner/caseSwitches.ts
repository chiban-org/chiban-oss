import type { DbOrTx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadPack } from '@/features/packs/loadPack'

export interface CaseTypeSettings {
  switches: Readonly<Record<string, boolean>>
  optionalStatesOff: readonly string[]
}

function packDefaults(): Record<string, boolean> {
  return Object.fromEntries((loadPack().switches ?? []).map((s) => [s.key, s.default]))
}

export async function caseTypeSettings(
  db: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
): Promise<CaseTypeSettings> {
  const defaults = packDefaults()
  if (ref.kind !== 'application') return { switches: defaults, optionalStatesOff: [] }
  const app = await loadApplicationContext(db, ref.id, signal)
  const workflow = app?.typeBody.workflow
  return {
    switches: { ...defaults, ...workflow?.switches },
    optionalStatesOff: Object.entries(workflow?.optionalStates ?? {})
      .filter(([, on]) => !on)
      .map(([state]) => state),
  }
}

export async function caseSwitches(
  db: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
): Promise<Readonly<Record<string, boolean>>> {
  return (await caseTypeSettings(db, ref, signal)).switches
}
