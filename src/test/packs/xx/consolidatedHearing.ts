import type { ClockRule, Lifecycle, LinkKind, StatePack } from '@/features/packs/schema'
import { XX_BOARD_HEARING_KEY, XX_BOARD_HEARING_LIFECYCLE } from './hearingLifecycle'
import { XX_PACK } from './index'
import { XX_OPTIONAL_HEARING, XX_PB_SUBDIVISION_KEY, xxPackWith } from './variants'

const WASHINGTON_CONSOLIDATED = {
  label: 'RCW 36.70B.060',
  url: 'https://app.leg.wa.gov/RCW/default.aspx?cite=36.70B.060',
}

export const XX_CONSOLIDATED_KEY = 'xx.consolidated'
export const XX_CONSOLIDATED_MEMBER = 'xx.consolidated_member'
export const XX_AFTER_HEARING = 'xx.after_hearing'
export const XX_HEARD_VARIANCE_KEY = 'xx.heard_variance'
export const XX_CONSOLIDATED_CLASSIFICATIONS = ['xx.board_variance', XX_PB_SUBDIVISION_KEY]

const AFTER_HEARING: ClockRule = {
  kind: 'clock',
  key: XX_AFTER_HEARING,
  version: 1,
  label: 'Decision after the consolidated hearing',
  citation: WASHINGTON_CONSOLIDATED,
  clockType: 'action_due',
  whose: 'board',
  startEvent: 'hearing_held',
  length: { unit: 'days', value: 30 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The statute states no consequence.' },
  extension: { allowed: false, note: 'The statute provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

export const XX_CONSOLIDATED: Lifecycle = {
  key: XX_CONSOLIDATED_KEY,
  version: 1,
  caseKind: 'project_case',
  initial: 'open',
  states: [
    { key: 'open', label: 'Open', category: 'open' },
    { key: 'closed', label: 'Closed', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'close',
      label: 'Close the consolidated review',
      from: 'open',
      to: 'closed',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
  ],
}

export const XX_HEARD_VARIANCE: Lifecycle = {
  ...XX_BOARD_HEARING_LIFECYCLE,
  key: XX_HEARD_VARIANCE_KEY,
  transitions: XX_BOARD_HEARING_LIFECYCLE.transitions.map((t) =>
    t.key === 'decide' && t.action.type === 'body_vote'
      ? { ...t, action: { ...t.action, venue: 'held_hearing' as const } }
      : t,
  ),
}

export const XX_CONSOLIDATED_LINK: LinkKind = {
  key: XX_CONSOLIDATED_MEMBER,
  label: 'Heard together',
  shape: 'project',
  from: 'project_case',
  to: 'application',
  delivers: {
    events: ['hearing_held'],
    to: { caseKinds: ['application'], classifications: XX_CONSOLIDATED_CLASSIFICATIONS },
  },
}

const base = XX_PACK.manifest
const RULES = [...base.rules, AFTER_HEARING]
function heardTogether<
  C extends { key: string; lifecycleKey?: string; mandatoryRuleKeys: string[] },
>(c: C): C {
  if (!XX_CONSOLIDATED_CLASSIFICATIONS.includes(c.key)) return c
  const lifecycleKey =
    c.lifecycleKey === XX_BOARD_HEARING_KEY ? XX_HEARD_VARIANCE_KEY : c.lifecycleKey
  return { ...c, lifecycleKey, mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_AFTER_HEARING] }
}

const CLASSIFICATIONS = XX_OPTIONAL_HEARING.manifest.classifications.map(heardTogether)

export const XX_CONSOLIDATED_PACK: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: CLASSIFICATIONS,
    lifecycles: [...(base.lifecycles ?? []), XX_HEARD_VARIANCE, XX_CONSOLIDATED],
    linkKinds: [...(base.linkKinds ?? []), XX_CONSOLIDATED_LINK],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
