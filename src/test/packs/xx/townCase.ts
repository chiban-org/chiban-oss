import type { ClockRule, HoldKind, Lifecycle, LinkKind, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_OPTIONAL_HEARING, XX_PB_SUBDIVISION_KEY, xxPackWith } from './variants'

const PENNSYLVANIA_CURATIVE = {
  label: '53 P.S. 10609.2 (Pennsylvania Municipalities Planning Code 609.2)',
  url: 'https://www.legis.state.pa.us/cfdocs/legis/LI/uconsCheck.cfm?txtType=HTM&yr=1968&sessInd=0&smthLwInd=0&act=247',
}
const VERMONT_BYLAW_NOTICE = {
  label: '24 V.S.A. 4449(d)',
  url: 'https://legislature.vermont.gov/statutes/section/24/117/04449',
}

export const XX_CURATIVE_KEY = 'xx.municipal_curative'
export const XX_CURATIVE_LABEL = 'Curative amendment challenge to an ordinance'
export const XX_BYLAW_KEY = 'xx.bylaw_notice'
export const XX_INVALIDITY_DECLARED = 'xx.invalidity_declared'
export const XX_AMENDMENT_ADOPTED = 'xx.amendment_adopted'
export const XX_BYLAW_NOTICED = 'xx.bylaw_noticed'
export const XX_CURATIVE_MORATORIUM = 'xx.curative_moratorium'
export const XX_CURATIVE_REACH = 'xx.curative_reach'
export const XX_BYLAW_REACH = 'xx.bylaw_reach'
export const XX_CURATIVE_LAPSE = 'xx.curative.lapse'
export const XX_INTERIM_WINDOW = 'xx.interim_window'
export const XX_INTERIM_CLASSIFICATION = 'xx.board_variance'

const CLOCK = {
  kind: 'clock',
  version: 1,
  direction: 'after',
  waivable: false,
  overridePolicy: { policy: 'fixed' },
  extension: { allowed: false, note: 'The act provides no extension.' },
} as const

const CURATIVE_LAPSE: ClockRule = {
  ...CLOCK,
  key: XX_CURATIVE_LAPSE,
  label: 'Curative amendment period',
  citation: PENNSYLVANIA_CURATIVE,
  clockType: 'action_due',
  whose: 'official',
  startEvent: XX_INVALIDITY_DECLARED,
  cancelledBy: XX_AMENDMENT_ADOPTED,
  length: { unit: 'days', value: 180 },
  consequence: {
    kind: 'lifecycle_outcome',
    text: 'If no curative amendment is adopted in time, the declaration lapses by law.',
  },
}

const INTERIM_WINDOW: ClockRule = {
  ...CLOCK,
  key: XX_INTERIM_WINDOW,
  label: 'Review under the noticed bylaw',
  citation: VERMONT_BYLAW_NOTICE,
  clockType: 'filing_window',
  whose: 'official',
  startEvent: XX_BYLAW_NOTICED,
  length: { unit: 'days', value: 150 },
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
}

const releaseMembers = {
  type: 'release_hold',
  holdKind: XX_CURATIVE_MORATORIUM,
  target: 'members',
  ifActive: true,
} as const

export const XX_CURATIVE: Lifecycle = {
  key: XX_CURATIVE_KEY,
  version: 1,
  label: XX_CURATIVE_LABEL,
  caseKind: 'town_case',
  initial: 'filed',
  clockRules: [XX_CURATIVE_LAPSE],
  states: [
    { key: 'filed', label: 'Filed', category: 'intake' },
    { key: 'declared', label: 'Ordinance declared invalid', category: 'open' },
    {
      key: 'adopted',
      label: 'Curative amendment adopted',
      category: 'closed_approved',
      terminal: true,
    },
    { key: 'lapsed', label: 'Lapsed', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'declare_invalidity',
      label: 'Declare the ordinance invalid',
      from: 'filed',
      to: 'declared',
      action: { type: 'staff_action' },
      actors: ['official'],
      emits: [XX_INVALIDITY_DECLARED],
      effects: [{ type: 'place_hold', holdKind: XX_CURATIVE_MORATORIUM, target: 'members' }],
      citation: PENNSYLVANIA_CURATIVE,
    },
    {
      key: 'adopt_amendment',
      label: 'Adopt the curative amendment',
      from: 'declared',
      to: 'adopted',
      action: { type: 'staff_action' },
      actors: ['official'],
      emits: [XX_AMENDMENT_ADOPTED],
      effects: [releaseMembers],
      citation: PENNSYLVANIA_CURATIVE,
    },
    {
      key: 'lapse',
      label: 'The declaration lapses',
      from: 'declared',
      to: 'lapsed',
      action: { type: 'staff_action' },
      actors: ['operation_of_law'],
      effects: [releaseMembers],
      operationOfLaw: {
        clock: XX_CURATIVE_LAPSE,
        trigger: 'on_elapse',
        effectiveOn: 'original_due',
      },
      citation: PENNSYLVANIA_CURATIVE,
    },
  ],
}

export const XX_BYLAW: Lifecycle = {
  key: XX_BYLAW_KEY,
  version: 1,
  caseKind: 'town_case',
  initial: 'drafted',
  states: [
    { key: 'drafted', label: 'Drafted', category: 'intake' },
    { key: 'published', label: 'Notice published', category: 'open' },
    { key: 'closed', label: 'Closed', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'publish',
      label: 'Publish the bylaw notice',
      from: 'drafted',
      to: 'published',
      action: { type: 'staff_action' },
      actors: ['official'],
      emits: [XX_BYLAW_NOTICED],
      citation: VERMONT_BYLAW_NOTICE,
    },
    {
      key: 'close',
      label: 'Close',
      from: 'published',
      to: 'closed',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
  ],
}

const CURATIVE_REACH: LinkKind = {
  key: XX_CURATIVE_REACH,
  label: 'Held by the curative amendment',
  shape: 'town',
  from: 'town_case',
  to: 'application',
  holdsReach: [
    {
      holdKind: XX_CURATIVE_MORATORIUM,
      to: {
        caseKinds: ['application'],
        classifications: [XX_PB_SUBDIVISION_KEY],
        inCategory: ['intake', 'open'],
      },
    },
  ],
}

const BYLAW_REACH: LinkKind = {
  key: XX_BYLAW_REACH,
  label: 'Reviewed under the noticed bylaw',
  shape: 'town',
  from: 'town_case',
  to: 'application',
  delivers: {
    events: [XX_BYLAW_NOTICED],
    to: { caseKinds: ['application'], filed: { after: 'source_event' } },
  },
}

const MORATORIUM: HoldKind = {
  key: XX_CURATIVE_MORATORIUM,
  label: 'Held while the curative amendment is pending',
}

const base = XX_PACK.manifest
const RULES = [...base.rules, CURATIVE_LAPSE, INTERIM_WINDOW]
const CLASSIFICATIONS = XX_OPTIONAL_HEARING.manifest.classifications.map((c) =>
  c.key === XX_INTERIM_CLASSIFICATION
    ? { ...c, mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_INTERIM_WINDOW] }
    : c,
)

export const XX_TOWN_CASE_PACK: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: CLASSIFICATIONS,
    events: [
      ...(base.events ?? []),
      { key: XX_INVALIDITY_DECLARED, label: 'Ordinance declared invalid' },
      { key: XX_AMENDMENT_ADOPTED, label: 'Curative amendment adopted' },
      { key: XX_BYLAW_NOTICED, label: 'Bylaw notice published' },
    ],
    lifecycles: [...(base.lifecycles ?? []), XX_CURATIVE, XX_BYLAW],
    linkKinds: [...(base.linkKinds ?? []), CURATIVE_REACH, BYLAW_REACH],
    holdKinds: [...(base.holdKinds ?? []), MORATORIUM],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
