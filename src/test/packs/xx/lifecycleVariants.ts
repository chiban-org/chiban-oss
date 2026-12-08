import type { CaseKind } from '@/features/lifecycle/caseRef'
import type {
  Lifecycle,
  LifecycleState,
  LifecycleTransition,
  PackManifest,
  StatePack,
} from '@/features/packs/schema'
import { XX_BOARD_HEARING_KEY } from './hearingLifecycle'
import { XX_LIFECYCLE } from './lifecycle'
import { XX_ORDER_APPEAL_LIFECYCLES } from './orderAppealLifecycle'
import { XX_BOARD_KEY, XX_PERMIT_KEY } from './permitLifecycle'
import { withPhaseFiveLinks } from './phaseFive'

const XX_BASE_LIFECYCLE_KEYS = [
  XX_PERMIT_KEY,
  XX_BOARD_KEY,
  XX_BOARD_HEARING_KEY,
  ...XX_ORDER_APPEAL_LIFECYCLES.map((l) => l.key),
]
const PHASE_FIVE_KINDS: readonly CaseKind[] = [
  'enforcement_case',
  'enforcement_order',
  'citation',
  'inspection',
  'records_request',
]

function keptAsIs(lifecycle: Lifecycle): boolean {
  return (
    XX_BASE_LIFECYCLE_KEYS.includes(lifecycle.key) || PHASE_FIVE_KINDS.includes(lifecycle.caseKind)
  )
}

export function xxLifecycleWith(
  change: (lifecycle: Lifecycle) => Lifecycle,
  manifest?: Partial<PackManifest>,
): StatePack {
  const merged = { ...XX_LIFECYCLE.manifest, ...manifest }
  const lifecycles = (merged.lifecycles ?? []).map((l) => (keptAsIs(l) ? l : change(l)))
  const next = { ...merged, lifecycles, linkKinds: withPhaseFiveLinks(merged.linkKinds ?? []) }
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
