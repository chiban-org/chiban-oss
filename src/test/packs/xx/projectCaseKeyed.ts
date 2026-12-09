import type { LifecycleTransition, PackRule, StatePack } from '@/features/packs/schema'
import { XX_MEMBER_DECISION, XX_SEQRA_KEY, XX_SEQRA_MEMBER, XX_SEQRA_PACK } from './projectCase'

export const XX_SEQRA_MILESTONE = 'xx.seqra_milestone'

const NOTE_MILESTONE: LifecycleTransition = {
  key: 'note_milestone',
  label: 'Note a review milestone',
  from: 'complete',
  action: {
    type: 'staff_action',
    extraFields: [{ key: 'milestone', label: 'Milestone', type: 'text', required: true }],
  },
  actors: ['official'],
  instanceField: 'milestone',
  emits: [XX_SEQRA_MILESTONE],
}

function startsOnMilestone<R extends PackRule>(rule: R): R {
  return rule.kind === 'clock' && rule.key === XX_MEMBER_DECISION
    ? { ...rule, startEvent: XX_SEQRA_MILESTONE }
    : rule
}

const base = XX_SEQRA_PACK.manifest

export const XX_SEQRA_KEYED_PACK: StatePack = {
  ...XX_SEQRA_PACK,
  manifest: {
    ...base,
    rules: base.rules.map(startsOnMilestone),
    events: [...(base.events ?? []), { key: XX_SEQRA_MILESTONE, label: 'Review milestone' }],
    lifecycles: (base.lifecycles ?? []).map((l) =>
      l.key === XX_SEQRA_KEY ? { ...l, transitions: [...l.transitions, NOTE_MILESTONE] } : l,
    ),
    linkKinds: (base.linkKinds ?? []).map((k) =>
      k.key === XX_SEQRA_MEMBER && k.delivers !== undefined
        ? { ...k, delivers: { ...k.delivers, events: [...k.delivers.events, XX_SEQRA_MILESTONE] } }
        : k,
    ),
  },
  ruleAreas: XX_SEQRA_PACK.ruleAreas.map((area) => ({
    ...area,
    rules: area.rules.map(startsOnMilestone),
  })),
}
