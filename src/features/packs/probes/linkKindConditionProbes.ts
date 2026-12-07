import type { OnlyWhen } from '@/features/packs/schema'
import { conditionProbesAt } from './conditionCases'
import { BASE_FILTER, manifestOfLink, REACH, reachFits } from './linkKindFixtures'
import type { FieldProbe } from './probe'

function observeAt(to: 'delivers' | 'holdsReach', condition: OnlyWhen): unknown {
  const filter = { ...BASE_FILTER, qualifies: condition }
  return reachFits(
    manifestOfLink(
      to === 'delivers'
        ? { ...REACH, delivers: REACH.delivers && { ...REACH.delivers, to: filter } }
        : { ...REACH, holdsReach: REACH.holdsReach?.map((r) => ({ ...r, to: filter })) },
    ),
  )
}

export function linkKindConditionProbes(): Record<string, FieldProbe> {
  return {
    ...conditionProbesAt('link_kind.delivers.to.qualifies', (c) => observeAt('delivers', c)),
    ...conditionProbesAt('link_kind.holdsReach.to.qualifies', (c) => observeAt('holdsReach', c)),
  }
}
