import type {
  FactCondition,
  Lifecycle,
  LifecycleTransition,
  LinkKind,
  StatePack,
} from '@/features/packs/schema'
import { XX_BOARD_HEARING_LIFECYCLE } from '../hearingLifecycle'
import { XX_PACK } from '../index'
import { xxPackWith } from '../variants'

export const XX_COUNTED_KEY = 'xx.counted_hearings'
export const XX_HEARD_WITH = 'xx.heard_with'
export const XX_HEARING_CONTINUED = 'xx.hearing_continued'

const CITATION = {
  label: 'Vellmora Permit Act 40',
  url: 'https://laws.example/vellmora/permit-act',
}

export const HEARINGS_AT_MOST_THREE: FactCondition = {
  fact: 'count',
  of: { stepType: 'hearing' },
  scope: 'case_and_links',
  lte: 3,
}

export const CONTINUED_TWICE: FactCondition = {
  fact: 'count',
  of: { event: XX_HEARING_CONTINUED },
  scope: 'case',
  gte: 2,
}

const STAFF = { type: 'staff_action' } as const

const ADDED: LifecycleTransition[] = [
  {
    key: 'reopen_intake',
    label: 'Return to intake for another hearing',
    from: 'under_review',
    to: 'submitted',
    action: STAFF,
    actors: ['official'],
  },
  {
    key: 'strike_hearing',
    label: 'Strike the last hearing',
    from: 'submitted',
    to: 'submitted',
    action: STAFF,
    actors: ['official'],
    effects: [{ type: 'supersede', transitions: ['hold_hearing'] }],
  },
  {
    key: 'note_continuance',
    label: 'Note a continuance',
    from: 'under_review',
    to: 'under_review',
    action: STAFF,
    actors: ['official'],
    emits: [XX_HEARING_CONTINUED],
  },
  {
    key: 'close_continued',
    label: 'Close the continued hearing',
    from: 'under_review',
    to: 'under_review',
    action: STAFF,
    actors: ['official'],
    when: CONTINUED_TWICE,
    citation: CITATION,
  },
]

export const XX_COUNTED_LIFECYCLE: Lifecycle = {
  ...XX_BOARD_HEARING_LIFECYCLE,
  key: XX_COUNTED_KEY,
  transitions: [
    ...XX_BOARD_HEARING_LIFECYCLE.transitions.map((t) =>
      t.key === 'open_hearing'
        ? { ...t, key: 'hold_hearing', when: HEARINGS_AT_MOST_THREE, citation: CITATION }
        : t,
    ),
    ...ADDED,
  ],
}

const HEARD_WITH: LinkKind = {
  key: XX_HEARD_WITH,
  label: 'Heard with',
  shape: 'prerequisite',
  from: 'application',
  to: 'application',
}

const base = XX_PACK.manifest

export const XX_COUNTED_PACK: StatePack = xxPackWith({
  manifest: {
    lifecycles: [...(base.lifecycles ?? []), XX_COUNTED_LIFECYCLE],
    classifications: base.classifications.map((c) =>
      c.key === 'xx.board_variance' ? { ...c, lifecycleKey: XX_COUNTED_KEY } : c,
    ),
    events: [...(base.events ?? []), { key: XX_HEARING_CONTINUED, label: 'Hearing continued' }],
    linkKinds: [...(base.linkKinds ?? []), HEARD_WITH],
  },
})
