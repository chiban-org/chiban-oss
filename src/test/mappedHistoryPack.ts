import type { Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_APP_LIFECYCLES } from '@/test/packs/xx/appLifecycles'
import { XX_PERMIT_KEY, XX_PERMIT_LIFECYCLE } from '@/test/packs/xx/permitLifecycle'

export const RENAMED_SUSPENDED = 'on_hold'
export const RENAMED_DECIDE = 'determine'

const renameState = (key: string): string => (key === 'suspended' ? RENAMED_SUSPENDED : key)

function withDecisionNode(t: LifecycleTransition): LifecycleTransition {
  return t.key === 'decide'
    ? { ...t, effects: [{ type: 'add_decision_node', kind: 'administrative_decision' }] }
    : t
}

const V1: Lifecycle = {
  ...XX_PERMIT_LIFECYCLE,
  transitions: XX_PERMIT_LIFECYCLE.transitions.map(withDecisionNode),
}

function renamedTo(to: LifecycleTransition['to']): LifecycleTransition['to'] {
  return typeof to === 'string' ? renameState(to) : to
}

function renamedInV2(t: LifecycleTransition): LifecycleTransition {
  return {
    ...t,
    ...(t.key === 'decide' ? { key: RENAMED_DECIDE, label: 'Determine' } : {}),
    from: typeof t.from === 'string' ? renameState(t.from) : t.from.map(renameState),
    to: renamedTo(t.to),
  }
}

const V2: Lifecycle = {
  ...V1,
  version: 2,
  states: V1.states.map((s) =>
    s.key === 'suspended' ? { ...s, key: RENAMED_SUSPENDED, label: 'On hold' } : s,
  ),
  transitions: V1.transitions.map(renamedInV2),
  lifecycleTransitions: [{ fromVersion: 1, states: { suspended: RENAMED_SUSPENDED } }],
}

function packWith(lifecycles: Lifecycle[]): StatePack {
  return {
    ...XX_APP_LIFECYCLES,
    manifest: {
      ...XX_APP_LIFECYCLES.manifest,
      lifecycles: [
        ...(XX_APP_LIFECYCLES.manifest.lifecycles ?? []).filter((l) => l.key !== XX_PERMIT_KEY),
        ...lifecycles,
      ],
    },
  }
}

export const XX_HISTORY_V1 = packWith([V1])
export const XX_HISTORY_V1_V2 = packWith([V1, V2])
