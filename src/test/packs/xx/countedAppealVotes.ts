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
