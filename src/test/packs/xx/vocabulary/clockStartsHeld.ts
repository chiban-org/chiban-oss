import type { HoldKind, StatePack } from '@/features/packs/schema'
import {
  agreementLifecycle,
  field,
  INSTANCE_CLOCK,
  recordOnly,
  withClockStartRules,
  XX_INSTANCE_WINDOW,
} from './clockStarts'

export const XX_INSTANCE_PAUSE = 'xx.inst.pause'

const PAUSE_KIND: HoldKind = {
  key: XX_INSTANCE_PAUSE,
  label: 'Permit windows paused',
  pausesClocks: [XX_INSTANCE_WINDOW],
}

export const XX_HELD_INSTANCES_CASE = agreementLifecycle(
  'xx.held_instances_case',
  [
    recordOnly('open_permit', 'Open a permit window', [field('permit', 'Permit', 'text')], {
      instanceField: 'permit',
      emits: [INSTANCE_CLOCK.startEvent],
    }),
    recordOnly('pause_windows', 'Pause the windows', [], {
      effects: [{ type: 'place_hold', holdKind: XX_INSTANCE_PAUSE, target: 'self' }],
    }),
    recordOnly('resume_windows', 'Resume the windows', [], {
      effects: [{ type: 'release_hold', holdKind: XX_INSTANCE_PAUSE, target: 'self' }],
    }),
  ],
  [XX_INSTANCE_WINDOW],
)

export function withHeldInstanceClock(pack: StatePack): StatePack {
  const added = withClockStartRules(pack, [INSTANCE_CLOCK], [INSTANCE_CLOCK.startEvent])
  const m = added.manifest
  return { ...added, manifest: { ...m, holdKinds: [...(m.holdKinds ?? []), PAUSE_KIND] } }
}
