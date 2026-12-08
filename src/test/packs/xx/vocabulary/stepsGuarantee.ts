import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '../lifecycle'
import { xxReviewWith } from './stepsKit'

export const XX_ACT_54 = {
  label: 'Vellmora Permit Act 54',
  url: 'https://laws.example/vellmora/54',
}
export const XX_GUARANTEE_WAIT = 'xx.guarantee_wait'
export const XX_GUARANTEE_POSTED = 'xx.guarantee_posted'

function release(key: string, label: string, shareBps?: number): LifecycleTransition {
  return {
    key,
    label,
    from: 'before_land_board',
    action: { type: 'staff_action' },
    actors: ['official'],
    effects: [
      shareBps === undefined
        ? { type: 'release_guarantee' }
        : { type: 'release_guarantee', shareBps },
    ],
    citation: XX_ACT_54,
  }
}

const MOVES: LifecycleTransition[] = [
  {
    key: 'require_guarantee',
    label: 'Require a performance guarantee',
    from: 'before_land_board',
    action: { type: 'staff_action' },
    actors: ['official'],
    effects: [{ type: 'place_hold', holdKind: XX_GUARANTEE_WAIT, target: 'self' }],
    citation: XX_ACT_54,
  },
  {
    key: 'post_guarantee',
    label: 'Post the performance guarantee',
    from: 'before_land_board',
    action: { type: 'performance_guarantee' },
    actors: ['official'],
    emits: [XX_GUARANTEE_POSTED],
    citation: XX_ACT_54,
  },
  release('release_part', 'Release part of the guarantee', 4000),
  release('release_most', 'Release most of the guarantee', 7000),
  release('release_rest', 'Release the rest of the guarantee'),
]

export const XX_GUARANTEES: StatePack = xxReviewWith({
  transitions: MOVES,
  events: [{ key: XX_GUARANTEE_POSTED, label: 'Performance guarantee posted' }],
  manifest: {
    holdKinds: [
      ...(XX_LIFECYCLE.manifest.holdKinds ?? []),
      {
        key: XX_GUARANTEE_WAIT,
        label: 'Waiting for the performance guarantee',
        releaseOn: { events: [XX_GUARANTEE_POSTED] },
        citation: XX_ACT_54,
      },
    ],
  },
})
