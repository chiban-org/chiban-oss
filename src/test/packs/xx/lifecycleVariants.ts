import type {
  Lifecycle,
  LifecycleState,
  LifecycleTransition,
  PackManifest,
  StatePack,
} from '@/features/packs/schema'
import { XX_LIFECYCLE } from './lifecycle'

export function xxLifecycleWith(
  change: (lifecycle: Lifecycle) => Lifecycle,
  manifest?: Partial<PackManifest>,
): StatePack {
  const merged = { ...XX_LIFECYCLE.manifest, ...manifest }
  const lifecycles = (merged.lifecycles ?? []).map(change)
  const next = { ...merged, lifecycles }
  return {
    ...XX_LIFECYCLE,
    manifest: next,
    classificationKeys: next.classifications.map((c) => c.key),
  }
}

export function mapTransition(
  key: string,
  patch: Partial<LifecycleTransition>,
): (lifecycle: Lifecycle) => Lifecycle {
  return (lifecycle) => ({
    ...lifecycle,
    transitions: lifecycle.transitions.map((t) => (t.key === key ? { ...t, ...patch } : t)),
  })
}

export function mapState(
  key: string,
  patch: Partial<LifecycleState>,
): (lifecycle: Lifecycle) => Lifecycle {
  return (lifecycle) => ({
    ...lifecycle,
    states: lifecycle.states.map((s) => (s.key === key ? { ...s, ...patch } : s)),
  })
}

export function withSwitchDefault(key: string, value: boolean): Partial<PackManifest> {
  return {
    switches: (XX_LIFECYCLE.manifest.switches ?? []).map((s) =>
      s.key === key ? { ...s, default: value } : s,
    ),
  }
}

export const REQUEST_GRANT: LifecycleTransition = {
  key: 'request_grant',
  label: 'Ask for the grant by silence',
  from: 'before_land_board',
  action: { type: 'review_request', clock: 'xx.sr.decision' },
  actors: ['applicant'],
}
