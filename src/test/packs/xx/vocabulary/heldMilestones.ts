import type { HoldKind, Lifecycle, StatePack } from '@/features/packs/schema'
import {
  agreementLifecycle,
  recordOnly,
  withAgreement,
  XX_AGREEMENT,
  XX_DA_MILESTONE,
} from './clockStarts'

export const XX_MILESTONE_STAY = 'xx.da.milestone_stay'
export const XX_MILESTONES_RESUMED = 'xx.da.milestones_resumed'
export const MILESTONE_RELEASE_DAYS = 7

const STAY: HoldKind = {
  key: XX_MILESTONE_STAY,
  label: 'Milestone stay',
  pausesClocks: [XX_DA_MILESTONE],
  releaseOn: { events: [XX_MILESTONES_RESUMED] },
  onRelease: [
    {
      type: 'adjust_clock',
      clock: XX_DA_MILESTONE,
      kind: 'tolling',
      days: MILESTONE_RELEASE_DAYS,
      reason: 'The stay adds a week on release.',
      ifOpen: true,
    },
  ],
}

export const XX_HELD_AGREEMENT: Lifecycle = agreementLifecycle(
  XX_AGREEMENT.key,
  [
    ...XX_AGREEMENT.transitions.filter((t) => t.key !== 'end'),
    recordOnly('stay_milestones', 'Stay the milestones', [], {
      effects: [{ type: 'place_hold', holdKind: XX_MILESTONE_STAY, target: 'self' }],
    }),
    recordOnly('resume_milestones', 'Resume the milestones', [], {
      emits: [XX_MILESTONES_RESUMED],
    }),
  ],
  XX_AGREEMENT.clockRules ?? [],
)

export function withHeldMilestones(pack: StatePack): StatePack {
  const agreed = withAgreement(pack).manifest
  return {
    ...pack,
    manifest: {
      ...agreed,
      events: [
        ...(agreed.events ?? []),
        { key: XX_MILESTONES_RESUMED, label: 'Milestones resumed' },
      ],
      holdKinds: [...(agreed.holdKinds ?? []), STAY],
    },
  }
}
