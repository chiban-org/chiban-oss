import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type {
  Lifecycle,
  LifecycleState,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_BOARD_LIFECYCLE } from './boardLifecycle'
import {
  XX_DISQUALIFICATION,
  XX_DQ_BOARD_DECIDE,
  XX_DQ_CLASSIFICATION,
  XX_DQ_PROCESS,
  XX_DQ_TYPE,
} from './disqualification'
import { XX_EVENT_RULES } from './eventRules'
import { xxPackWith } from './variants'

const PANEL = 'review_panel'
const LAND = 'land_board'
const BOTH = [PANEL, LAND]

export const XX_LAND_BOARD_KEY = 'xx.board_land'
export const XX_TWO_BOARD_KEY = 'xx.board_two'
export const XX_TWO_BOARD_SITE_KEY = 'xx.board_two_site'
export const XX_TWO_BOARD_DQ_KEY = 'xx.two_board_disqualification'
export const XX_TWO_BOARD_DQ_TYPE_KEY = 'DQT'

function withoutAuthority({ authority: _, ...state }: LifecycleState): LifecycleState {
  return state
}

export const XX_LAND_BOARD_LIFECYCLE: Lifecycle = {
  ...XX_BOARD_LIFECYCLE,
  key: XX_LAND_BOARD_KEY,
  states: XX_BOARD_LIFECYCLE.states.map((s) =>
    s.authority === PANEL ? { ...s, authority: LAND } : s,
  ),
  transitions: XX_BOARD_LIFECYCLE.transitions.map((t) =>
    t.actors.includes(PANEL) ? { ...t, actors: t.actors.map((a) => (a === PANEL ? LAND : a)) } : t,
  ),
}

const TWO_BOARD_LIFECYCLE: Lifecycle = {
  ...XX_BOARD_LIFECYCLE,
  key: XX_TWO_BOARD_KEY,
  states: XX_BOARD_LIFECYCLE.states.map(withoutAuthority),
  transitions: XX_BOARD_LIFECYCLE.transitions.map((t) =>
    t.actors.includes(PANEL) ? { ...t, actors: BOTH } : t,
  ),
}

const SITE_CLASSIFICATION: ProceedingClassification = {
  ...XX_DQ_CLASSIFICATION,
  key: XX_TWO_BOARD_SITE_KEY,
  label: 'Site plan before either board',
  lifecycleKey: XX_TWO_BOARD_KEY,
}

export const XX_TWO_BOARD_SITE: StatePack = xxPackWith({
  manifest: {
    ...XX_EVENT_RULES.manifest,
    classifications: [...XX_EVENT_RULES.manifest.classifications, SITE_CLASSIFICATION],
    lifecycles: [...(XX_EVENT_RULES.manifest.lifecycles ?? []), TWO_BOARD_LIFECYCLE],
  },
  pack: { ruleAreas: XX_EVENT_RULES.ruleAreas },
})

const TWO_BOARD_DQ_PROCESS: Lifecycle = {
  ...XX_DQ_PROCESS,
  key: XX_TWO_BOARD_DQ_KEY,
  states: XX_DQ_PROCESS.states.map(withoutAuthority),
  transitions: XX_DQ_PROCESS.transitions.map((t) =>
    t.key === XX_DQ_BOARD_DECIDE ? { ...t, actors: BOTH } : t,
  ),
}

const DQ_CLASSIFICATION: ProceedingClassification = {
  ...XX_DQ_CLASSIFICATION,
  key: XX_TWO_BOARD_DQ_KEY,
  lifecycleKey: XX_TWO_BOARD_DQ_KEY,
}

export const XX_TWO_BOARD_DQ_TYPE: ApplicationTypeBody = {
  ...XX_DQ_TYPE,
  key: XX_TWO_BOARD_DQ_TYPE_KEY,
  prefix: XX_TWO_BOARD_DQ_TYPE_KEY,
  classification: XX_TWO_BOARD_DQ_KEY,
}

export const XX_TWO_BOARD_DQ: StatePack = {
  ...XX_DISQUALIFICATION,
  manifest: {
    ...XX_DISQUALIFICATION.manifest,
    classifications: [...XX_DISQUALIFICATION.manifest.classifications, DQ_CLASSIFICATION],
    lifecycles: [...(XX_DISQUALIFICATION.manifest.lifecycles ?? []), TWO_BOARD_DQ_PROCESS],
  },
  classificationKeys: [...XX_DISQUALIFICATION.classificationKeys, XX_TWO_BOARD_DQ_KEY],
}
