import type { Lifecycle, StatePack } from '@/features/packs/schema'
import {
  XX_VERSIONED,
  XX_VERSIONED_KEY,
  XX_VERSIONED_V1,
  XX_VERSIONED_V2,
} from '@/test/packs/xx/versionedLifecycle'

const rename = (key: string): string => (key === 'staff_review' ? 'desk_review' : key)

const V3: Lifecycle = {
  ...XX_VERSIONED_V2,
  version: 3,
  states: XX_VERSIONED_V2.states.map((s) =>
    s.key === 'staff_review' ? { ...s, key: 'desk_review', label: 'Desk review' } : s,
  ),
  transitions: XX_VERSIONED_V2.transitions.map((t) => ({
    ...t,
    from: typeof t.from === 'string' ? rename(t.from) : t.from.map(rename),
    ...(typeof t.to === 'string' ? { to: rename(t.to) } : {}),
  })),
  lifecycleTransitions: [{ fromVersion: 2, states: { staff_review: 'desk_review' } }],
}

const MANIFEST = {
  ...XX_VERSIONED.manifest,
  lifecycles: [
    ...(XX_VERSIONED.manifest.lifecycles ?? []).filter((l) => l.key !== XX_VERSIONED_KEY),
    XX_VERSIONED_V1,
    XX_VERSIONED_V2,
    V3,
  ],
}

export const XX_VERSION_CHAIN: StatePack = { ...XX_VERSIONED, manifest: MANIFEST }
