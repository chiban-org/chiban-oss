import type { ClockRule, HoldKind, Lifecycle, LinkKind, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_OPTIONAL_HEARING, XX_PB_SUBDIVISION_KEY, xxPackWith } from './variants'

const NEW_YORK_SEQRA = {
  label: '6 NYCRR 617.6(b); General Municipal Law 239-m',
  url: 'https://www.law.cornell.edu/regulations/new-york/6-NYCRR-617.6',
}

export const XX_SEQRA_KEY = 'xx.seqra'
export const XX_SEQRA_MEMBER = 'xx.seqra_member'
export const XX_SEQRA_COMPLETE = 'xx.seqra_complete'
export const XX_SEQRA_WITHDRAWN = 'xx.seqra_withdrawn'
export const XX_SEQRA_REVIEW_HOLD = 'xx.seqra_review'
export const XX_MEMBER_DECISION = 'xx.member.decision'
export const XX_SEQRA_CLASSIFICATIONS = ['xx.board_variance', XX_PB_SUBDIVISION_KEY]

const MEMBER_DECISION: ClockRule = {
  kind: 'clock',
  key: XX_MEMBER_DECISION,
  version: 1,
  label: 'Decision after the coordinated review',
  citation: NEW_YORK_SEQRA,
  clockType: 'action_due',
  whose: 'official',
  startEvent: XX_SEQRA_COMPLETE,
  cancelledBy: XX_SEQRA_WITHDRAWN,
  length: { unit: 'days', value: 62 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The regulation states no consequence.' },
  extension: { allowed: false, note: 'The regulation provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

export const XX_SEQRA: Lifecycle = {
  key: XX_SEQRA_KEY,
  version: 1,
  caseKind: 'project_case',
  initial: 'open',
  states: [
    { key: 'open', label: 'Open', category: 'open' },
    { key: 'reviewing', label: 'Coordinated review', category: 'open' },
    { key: 'complete', label: 'Review complete', category: 'open' },
    { key: 'withdrawn', label: 'Review withdrawn', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'start_review',
      label: 'Start the coordinated review',
      from: 'open',
      to: 'reviewing',
      action: { type: 'staff_action' },
      actors: ['official'],
      effects: [{ type: 'place_hold', holdKind: XX_SEQRA_REVIEW_HOLD, target: 'members' }],
    },
    {
      key: 'complete_review',
      label: 'Complete the coordinated review',
      from: ['open', 'reviewing'],
      to: 'complete',
      action: { type: 'staff_action' },
      actors: ['official'],
      emits: [XX_SEQRA_COMPLETE],
      effects: [{ type: 'release_hold', holdKind: XX_SEQRA_REVIEW_HOLD, target: 'members' }],
    },
    {
      key: 'withdraw_review',
      label: 'Withdraw the coordinated review',
      from: 'complete',
      to: 'withdrawn',
      action: { type: 'staff_action' },
      actors: ['official'],
      emits: [XX_SEQRA_WITHDRAWN],
    },
  ],
}

const MEMBERS = { caseKinds: ['application' as const], classifications: XX_SEQRA_CLASSIFICATIONS }

export const XX_SEQRA_LINK: LinkKind = {
  key: XX_SEQRA_MEMBER,
  label: 'Reviewed together',
  shape: 'project',
  from: 'project_case',
  to: 'application',
  delivers: { events: [XX_SEQRA_COMPLETE, XX_SEQRA_WITHDRAWN], to: MEMBERS },
  holdsReach: [{ holdKind: XX_SEQRA_REVIEW_HOLD, to: MEMBERS }],
}

const REVIEW_HOLD: HoldKind = {
  key: XX_SEQRA_REVIEW_HOLD,
  label: 'Held for the coordinated review',
}

const base = XX_PACK.manifest
const RULES = [...base.rules, MEMBER_DECISION]
const CLASSIFICATIONS = XX_OPTIONAL_HEARING.manifest.classifications.map((c) =>
  XX_SEQRA_CLASSIFICATIONS.includes(c.key)
    ? { ...c, mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_MEMBER_DECISION] }
    : c,
)

export const XX_SEQRA_PACK: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: CLASSIFICATIONS,
    events: [
      ...(base.events ?? []),
      { key: XX_SEQRA_COMPLETE, label: 'Coordinated review complete' },
      { key: XX_SEQRA_WITHDRAWN, label: 'Coordinated review withdrawn' },
    ],
    lifecycles: [...(base.lifecycles ?? []), XX_SEQRA],
    linkKinds: [...(base.linkKinds ?? []), XX_SEQRA_LINK],
    holdKinds: [...(base.holdKinds ?? []), REVIEW_HOLD],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
