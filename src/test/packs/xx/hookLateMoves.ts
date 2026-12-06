import type { LifecycleTransition } from '@/features/packs/schema'
import { XX_HOOK_COURT_RULED } from './hookCourtRuling'
import { XX_SR_CITATION } from './lifecycleRules'

const cited = { citation: XX_SR_CITATION }

const LATE_EFFECTS: LifecycleTransition['effects'] = [
  { type: 'reverse_fees', stage: 'at_approval', leaving: ['decided'] },
  { type: 'supersede', transitions: ['by_law_grant'] },
  { type: 'add_decision_node', kind: 'planning_decision' },
]

export const XX_HOOK_LATE_TRANSITIONS: LifecycleTransition[] = [
  {
    key: 'vote_late_refuse',
    label: 'Refuse by a late vote',
    from: 'granted_by_law',
    to: 'refused',
    action: { type: 'staff_action', outcomes: ['denied'] },
    actors: ['official'],
    lateEntry: true,
    emits: ['final_action_taken'],
    effects: LATE_EFFECTS,
    ...cited,
  },
  {
    key: 'vote_late_grant',
    label: 'Grant by a late vote',
    from: 'granted_by_law',
    to: 'granted',
    action: { type: 'staff_action', outcomes: ['approved'] },
    actors: ['official'],
    lateEntry: true,
    emits: ['final_action_taken'],
    effects: LATE_EFFECTS,
    ...cited,
  },
  {
    key: 'note_late',
    label: 'Note a late step',
    from: 'granted_by_law',
    action: { type: 'staff_action' },
    actors: ['official'],
    lateEntry: true,
  },
  {
    key: 'court_reverse',
    label: 'Reverse by court order',
    from: 'granted',
    to: 'refused',
    action: { type: 'staff_action' },
    actors: ['court'],
    effects: [{ type: 'supersede', transitions: ['grant'] }],
    ...cited,
  },
  {
    key: 'court_remand',
    label: 'Remand by court order',
    from: ['refused', 'granted'],
    to: 'open',
    action: { type: 'staff_action' },
    actors: ['court'],
    reopens: true,
    ...cited,
  },
  XX_HOOK_COURT_RULED,
]
