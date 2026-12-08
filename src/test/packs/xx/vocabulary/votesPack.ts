import type {
  Lifecycle,
  LifecycleTransition,
  PackEvent,
  PackManifest,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_INTAKE_LIFECYCLES } from '@/test/packs/xx/intakeLifecycles'
import { XX_LAND_BOARD_LIFECYCLE } from '@/test/packs/xx/landBoardLifecycle'
import { xxPackWith } from '@/test/packs/xx/variants'

export const XX_VOTES_SITE_KEY = 'xx.votes_site'
export const XX_VOTES_LIFECYCLE_KEY = 'xx.votes_board'
export const XX_VOTES_TYPE = 'VT'
export const XX_BOARDS_ACT_3 = {
  label: 'Vellmora Boards Act 3',
  url: 'https://laws.example/vellmora/boards-act',
}

export interface VotesVariant {
  decide: (decide: LifecycleTransition) => LifecycleTransition
  transitions?: LifecycleTransition[]
  events?: PackEvent[]
  manifest?: Partial<PackManifest>
  classifications?: ProceedingClassification[]
  lifecycles?: Lifecycle[]
}

function votesLifecycle(variant: VotesVariant): Lifecycle {
  return {
    ...XX_LAND_BOARD_LIFECYCLE,
    key: XX_VOTES_LIFECYCLE_KEY,
    transitions: [
      ...XX_LAND_BOARD_LIFECYCLE.transitions.map((t) =>
        t.key === 'decide' ? variant.decide(t) : t,
      ),
      ...(variant.transitions ?? []),
    ],
  }
}

export function votesClassification(): ProceedingClassification {
  const base = XX_INTAKE_LIFECYCLES.manifest.classifications.find(
    (c) => c.lifecycleKey === XX_LAND_BOARD_LIFECYCLE.key,
  )
  return {
    ...(base as ProceedingClassification),
    key: XX_VOTES_SITE_KEY,
    label: 'Site plan by vote',
    lifecycleKey: XX_VOTES_LIFECYCLE_KEY,
  }
}

export function xxVotesPack(variant: VotesVariant): StatePack {
  const base = XX_INTAKE_LIFECYCLES.manifest
  return xxPackWith({
    manifest: {
      ...base,
      ...variant.manifest,
      classifications: [
        ...base.classifications,
        votesClassification(),
        ...(variant.classifications ?? []),
      ],
      lifecycles: [
        ...(base.lifecycles ?? []),
        votesLifecycle(variant),
        ...(variant.lifecycles ?? []),
      ],
      events: [...(base.events ?? []), ...(variant.events ?? [])],
    },
    pack: { ruleAreas: XX_INTAKE_LIFECYCLES.ruleAreas },
  })
}
