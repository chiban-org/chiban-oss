import type { Lifecycle, LifecycleTransition, LinkKind, StatePack } from '@/features/packs/schema'
import { XX_HOOK_ANSWER_KEY, XX_HOOK_KEY } from '../hookKeys'
import { XX_HOOK_PACK } from '../hookLifecycle'

export const XX_APPEAL_CHILD_OF = 'xx.appeal_child_of'
export const XX_RECONSIDERATION_OPENED = 'xx.reconsideration_opened'

const PERMIT_ACT_55 = {
  label: 'Vellmora Permit Act 55',
  url: 'https://laws.example/vellmora/permit-act',
}
const PERMIT_ACT_56 = {
  label: 'Vellmora Permit Act 56',
  url: 'https://laws.example/vellmora/permit-act',
}

const CONDITIONS = {
  key: 'conditions',
  label: 'Conditions',
  type: 'textarea',
  required: true,
} as const

const APPEAL_CHILD: LinkKind = {
  key: XX_APPEAL_CHILD_OF,
  label: 'Appeal',
  from: 'application',
  to: 'application',
}

const FAMILY_MOVES: LifecycleTransition[] = [
  {
    key: 'decide_with_conditions',
    label: 'Decide with conditions',
    from: 'open',
    to: 'granted',
    action: { type: 'staff_action', extraFields: [CONDITIONS] },
    actors: ['official'],
    emits: ['final_action_taken'],
    effects: [{ type: 'add_decision_node', kind: 'planning_decision' }],
    citation: PERMIT_ACT_55,
  },
  {
    key: 'reconsider_children',
    label: 'Open a reconsideration',
    from: 'granted',
    action: { type: 'staff_action' },
    actors: ['official'],
    effects: [
      {
        type: 'emit_on_children',
        event: XX_RECONSIDERATION_OPENED,
        links: [XX_APPEAL_CHILD_OF],
        openOnly: true,
      },
    ],
    citation: PERMIT_ACT_55,
  },
  {
    key: 'decide_appeal',
    label: 'Decide the appeal',
    from: 'open',
    to: 'granted',
    action: { type: 'staff_action', extraFields: [CONDITIONS] },
    actors: ['official'],
    effects: [
      { type: 'amend_parent_conditions', link: XX_APPEAL_CHILD_OF, transition: 'amend_conditions' },
    ],
    citation: PERMIT_ACT_56,
  },
  {
    key: 'amend_conditions',
    label: 'Amend the conditions on appeal',
    from: 'granted',
    action: { type: 'staff_action', extraFields: [CONDITIONS] },
    actors: ['official'],
    citation: PERMIT_ACT_56,
  },
]

function withFamilyMoves(l: Lifecycle): Lifecycle {
  return l.key === XX_HOOK_KEY ? { ...l, transitions: [...l.transitions, ...FAMILY_MOVES] } : l
}

const m = XX_HOOK_PACK.manifest

export const XX_CHILDREN_PACK: StatePack = {
  ...XX_HOOK_PACK,
  manifest: {
    ...m,
    rules: m.rules.map((r) =>
      r.key === XX_HOOK_ANSWER_KEY ? { ...r, cancelledBy: XX_RECONSIDERATION_OPENED } : r,
    ),
    events: [
      ...(m.events ?? []),
      { key: XX_RECONSIDERATION_OPENED, label: 'Reconsideration opened' },
    ],
    linkKinds: [...(m.linkKinds ?? []), APPEAL_CHILD],
    lifecycles: (m.lifecycles ?? []).map(withFamilyMoves),
  },
}

const ENFORCEMENT_AMENDS: LinkKind = {
  key: 'xx.enforcement_amends',
  label: 'Enforcement amendment',
  from: 'enforcement_case',
  to: 'enforcement_case',
}

const ENFORCEMENT_MOVES: LifecycleTransition[] = [
  {
    key: 'decide_enforcement_appeal',
    label: 'Decide the enforcement appeal',
    from: 'investigating',
    action: { type: 'staff_action', extraFields: [CONDITIONS] },
    actors: ['official'],
    effects: [
      {
        type: 'amend_parent_conditions',
        link: ENFORCEMENT_AMENDS.key,
        transition: 'reconsider_children',
      },
    ],
    citation: PERMIT_ACT_56,
  },
  {
    key: 'reconsider_children',
    label: 'Amend the enforcement conditions',
    from: 'investigating',
    action: { type: 'staff_action', extraFields: [CONDITIONS] },
    actors: ['official'],
    citation: PERMIT_ACT_56,
  },
]

function withEnforcementAmendment(l: Lifecycle): Lifecycle {
  return l.key === 'xx.enforcement'
    ? { ...l, transitions: [...l.transitions, ...ENFORCEMENT_MOVES] }
    : l
}

export const XX_CROSS_KIND_AMEND_PACK: StatePack = {
  ...XX_CHILDREN_PACK,
  manifest: {
    ...XX_CHILDREN_PACK.manifest,
    linkKinds: [...(XX_CHILDREN_PACK.manifest.linkKinds ?? []), ENFORCEMENT_AMENDS],
    lifecycles: (XX_CHILDREN_PACK.manifest.lifecycles ?? []).map(withEnforcementAmendment),
  },
}
