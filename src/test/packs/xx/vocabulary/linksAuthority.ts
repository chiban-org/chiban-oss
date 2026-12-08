import type {
  Determination,
  Lifecycle,
  LifecycleState,
  LifecycleTransition,
  OnlyWhen,
  StatePack,
} from '@/features/packs/schema'
import { XX_TWO_BOARD_KEY, XX_TWO_BOARD_SITE, XX_TWO_BOARD_SITE_KEY } from '../twoBoardDecision'

export const XX_COMBINED_KEY = 'xx.board_combined'
export const XX_USE_VARIANCE = 'xx.use_variance'
export const XX_COMBINED_TYPE_KEY = 'CB'

const BOARDS_ACT_5 = {
  label: 'Vellmora Boards Act 5',
  url: 'https://laws.example/vellmora/boards-act',
}

const VARIANCE_NEEDED: OnlyWhen = { fact: 'determination', key: XX_USE_VARIANCE, is: true }
const NO_VARIANCE: OnlyWhen = { fact: 'determination', key: XX_USE_VARIANCE, is: false }

const USE_VARIANCE: Determination = {
  key: XX_USE_VARIANCE,
  label: 'Use variance',
  recordPrompt: 'Record whether the project needs a use variance',
  recordedMessage: 'Use variance determination recorded.',
  missingText: 'The use variance determination has not been recorded.',
  activityPhrase: 'Recorded the use variance determination',
  citation: BOARDS_ACT_5,
  answers: [
    {
      key: 'needed',
      label: 'A use variance is needed',
      recordedText: 'The project needs a use variance.',
      satisfies: true,
      requires: null,
    },
    {
      key: 'not_needed',
      label: 'No use variance is needed',
      recordedText: 'The project needs no use variance.',
      satisfies: false,
      requires: null,
    },
  ],
}

const AUTHORITY_BY = {
  cases: [{ when: VARIANCE_NEEDED, authority: 'review_panel' }],
  otherwise: 'land_board',
}

function combinedState(s: LifecycleState): LifecycleState {
  return s.key === 'under_review' ? { ...s, authorityBy: AUTHORITY_BY } : s
}

function combinedMoves(t: LifecycleTransition): LifecycleTransition[] {
  if (t.key !== 'decide') return [t]
  return [
    { ...t, actors: ['land_board'], when: NO_VARIANCE, citation: BOARDS_ACT_5 },
    {
      ...t,
      key: 'decide_variance',
      label: 'Decide the use variance',
      actors: ['review_panel'],
      when: VARIANCE_NEEDED,
      purpose: undefined,
      citation: BOARDS_ACT_5,
    },
  ]
}

export function combinedLifecycle(base: Lifecycle): Lifecycle {
  return {
    ...base,
    key: XX_COMBINED_KEY,
    states: base.states.map(combinedState),
    transitions: base.transitions.flatMap(combinedMoves),
  }
}

const m = XX_TWO_BOARD_SITE.manifest
const twoBoard = (m.lifecycles ?? []).find((l) => l.key === XX_TWO_BOARD_KEY) as Lifecycle
const site = m.classifications.find((c) => c.key === XX_TWO_BOARD_SITE_KEY)

export const XX_COMBINED_PACK: StatePack = {
  ...XX_TWO_BOARD_SITE,
  manifest: {
    ...m,
    determinations: [...m.determinations, USE_VARIANCE],
    classifications: [
      ...m.classifications,
      ...(site === undefined
        ? []
        : [
            {
              ...site,
              key: XX_COMBINED_KEY,
              label: 'Combined board application',
              lifecycleKey: XX_COMBINED_KEY,
              determinationKeys: [XX_USE_VARIANCE],
              hearingNoticeWithoutAbutters: true,
            },
          ]),
    ],
    lifecycles: [...(m.lifecycles ?? []), combinedLifecycle(twoBoard)],
  },
  classificationKeys: [...XX_TWO_BOARD_SITE.classificationKeys, XX_COMBINED_KEY],
}
