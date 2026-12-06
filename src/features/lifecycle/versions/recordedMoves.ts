import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { PackManifestData } from '@/features/packs/schema/manifest'

type Lifecycles = Pick<PackManifestData, 'lifecycles'>

export interface RecordedUnder {
  lifecycleKey: string
  lifecycleVersion: number
}

function versionOf(pack: Lifecycles, at: RecordedUnder): Lifecycle | undefined {
  return (pack.lifecycles ?? []).find(
    (l) => l.key === at.lifecycleKey && l.version === at.lifecycleVersion,
  )
}

export function recordedTransition(
  pack: Lifecycles,
  row: RecordedUnder & { transitionKey: string },
): LifecycleTransition | undefined {
  return versionOf(pack, row)?.transitions.find((t) => t.key === row.transitionKey)
}

function nextMapping(
  pack: Lifecycles,
  key: string,
  from: number,
  upTo: number,
): { version: number; states: Record<string, string> } | null {
  const steps = (pack.lifecycles ?? [])
    .filter((l) => l.key === key && l.version > from && l.version <= upTo)
    .flatMap((l) =>
      (l.lifecycleTransitions ?? [])
        .filter((m) => m.fromVersion === from)
        .map((m) => ({ version: l.version, states: m.states })),
    )
  return steps.reduce<(typeof steps)[number] | null>(
    (best, s) => (best === null || s.version < best.version ? s : best),
    null,
  )
}

export function stateInVersion(
  pack: Lifecycles,
  at: RecordedUnder,
  state: string,
  toVersion: number,
): string {
  let version = at.lifecycleVersion
  let current = state
  while (version < toVersion) {
    const step = nextMapping(pack, at.lifecycleKey, version, toVersion)
    if (step === null) return current
    const renamed = new Map(Object.entries(step.states)).get(current)
    current = current === PRE_FILING_STATE ? current : (renamed ?? current)
    version = step.version
  }
  return current
}

export function enteredStateIn(
  pack: Lifecycles,
  row: RecordedUnder & { toState: string | null },
  toVersion: number,
): string | null {
  return row.toState === null ? null : stateInVersion(pack, row, row.toState, toVersion)
}
