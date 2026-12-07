import type { Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_APPEAL_CASES } from './appealLifecycles'
import { xxPackWith } from './variants'

function counted(t: LifecycleTransition): LifecycleTransition {
  if (t.action.type !== 'body_vote') return t
  const action = Object.fromEntries(Object.entries(t.action).filter(([k]) => k !== 'uncounted'))
  return { ...t, action: action as LifecycleTransition['action'] }
}

function withCountedVotes(l: Lifecycle): Lifecycle {
  return l.caseKind === 'appeal' ? { ...l, transitions: l.transitions.map(counted) } : l
}

const base = XX_APPEAL_CASES.manifest

export const XX_COUNTED_APPEAL_VOTES: StatePack = xxPackWith({
  manifest: {
    rules: base.rules,
    classifications: base.classifications,
    lifecycles: (base.lifecycles ?? []).map(withCountedVotes),
    linkKinds: base.linkKinds,
    events: base.events,
    holdKinds: base.holdKinds,
  },
  pack: { ruleAreas: XX_APPEAL_CASES.ruleAreas, appealRoutes: XX_APPEAL_CASES.appealRoutes },
})

function withDefeatedDenial(l: Lifecycle): Lifecycle {
  if (l.key !== 'xx.rehearing') return l
  return {
    ...l,
    transitions: l.transitions.map((t) =>
      t.key === 'rule' && t.action.type === 'body_vote'
        ? { ...t, action: { ...t.action, defeatedMotionOutcomes: ['rehearing_denied'] } }
        : t,
    ),
  }
}

const countedManifest = XX_COUNTED_APPEAL_VOTES.manifest

export const XX_DEFEATED_REHEARING_MOTION: StatePack = xxPackWith({
  manifest: {
    rules: countedManifest.rules,
    classifications: countedManifest.classifications,
    lifecycles: (countedManifest.lifecycles ?? []).map(withDefeatedDenial),
    linkKinds: countedManifest.linkKinds,
    events: countedManifest.events,
    holdKinds: countedManifest.holdKinds,
  },
  pack: { ruleAreas: XX_APPEAL_CASES.ruleAreas, appealRoutes: XX_APPEAL_CASES.appealRoutes },
})
