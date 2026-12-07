import type { Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx/index'
import { XX_PERMIT_KEY, XX_PERMIT_LIFECYCLE } from '@/test/packs/xx/permitLifecycle'

const SUSPENDED = 'suspended'
const ISSUED = 'issued'

function withoutSuspended(from: LifecycleTransition['from']): LifecycleTransition['from'] {
  return typeof from === 'string' ? from : from.filter((s) => s !== SUSPENDED)
}

function inPlace(t: LifecycleTransition): LifecycleTransition {
  if (t.purpose === 'suspend') return { ...t, to: ISSUED }
  return { ...t, from: withoutSuspended(t.from) }
}

const SUSPEND_IN_PLACE: Lifecycle = {
  ...XX_PERMIT_LIFECYCLE,
  states: XX_PERMIT_LIFECYCLE.states.filter((s) => s.key !== SUSPENDED),
  transitions: XX_PERMIT_LIFECYCLE.transitions
    .filter((t) => t.from !== SUSPENDED)
    .map(inPlace),
}

export const XX_SUSPEND_IN_PLACE: StatePack = {
  ...XX_PACK,
  manifest: {
    ...XX_PACK.manifest,
    lifecycles: [
      ...(XX_PACK.manifest.lifecycles ?? []).filter((l) => l.key !== XX_PERMIT_KEY),
      SUSPEND_IN_PLACE,
    ],
  },
}
