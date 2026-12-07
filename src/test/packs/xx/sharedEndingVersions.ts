import type { Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx/index'
import { XX_PERMIT_KEY, XX_PERMIT_LIFECYCLE } from '@/test/packs/xx/permitLifecycle'

export const SHARED_ENDING_V1 = 'ended'
export const SHARED_ENDING_V2 = 'finished'

const ENDINGS = ['withdrawn', 'expired']

function endingIn(state: string, ending: string): string {
  return ENDINGS.includes(state) ? ending : state
}

function sendingTo(t: LifecycleTransition, ending: string): LifecycleTransition {
  return typeof t.to === 'string' ? { ...t, to: endingIn(t.to, ending) } : t
}

function sharedEnding(version: number, ending: string): Lifecycle {
  return {
    ...XX_PERMIT_LIFECYCLE,
    version,
    states: [
      ...XX_PERMIT_LIFECYCLE.states.filter((s) => !ENDINGS.includes(s.key)),
      { key: ending, label: 'Ended', category: 'closed_other', terminal: true },
    ],
    transitions: XX_PERMIT_LIFECYCLE.transitions.map((t) => sendingTo(t, ending)),
  }
}

const V1 = sharedEnding(1, SHARED_ENDING_V1)

const V2: Lifecycle = {
  ...sharedEnding(2, SHARED_ENDING_V2),
  lifecycleTransitions: [{ fromVersion: 1, states: { [SHARED_ENDING_V1]: SHARED_ENDING_V2 } }],
}

function packWith(lifecycles: Lifecycle[]): StatePack {
  return {
    ...XX_PACK,
    manifest: {
      ...XX_PACK.manifest,
      lifecycles: [
        ...(XX_PACK.manifest.lifecycles ?? []).filter((l) => l.key !== XX_PERMIT_KEY),
        ...lifecycles,
      ],
    },
  }
}

export const XX_SHARED_ENDING_V1 = packWith([V1])
export const XX_SHARED_ENDING_V1_V2 = packWith([V1, V2])
