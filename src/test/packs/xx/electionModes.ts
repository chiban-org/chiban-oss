import type { ClockRule, PackRule, StatePack } from '@/features/packs/schema'
import type { VestingKind } from '@/features/packs/schema/vesting'
import { XX_ELECTION_KEYS, XX_ELECTION_MOVES, XX_ELECTION_RECOMPUTE_PACK } from './election'
import { XX_PERMIT_KEY } from './permitLifecycle'
import { xxPackWith } from './variants'
import { XX_VESTED_REVIEW_RULE, XX_VESTING_KEYS } from './vesting'
import { XX_MODE_KINDS, XX_MODES_PACK } from './vestingModes'

export const XX_OTHER_REVIEW_RULE = 'xx.other_review'

const electionManifest = XX_ELECTION_RECOMPUTE_PACK.manifest
const modesManifest = XX_MODES_PACK.manifest

const ELECTION_MOVES = (electionManifest.lifecycles ?? [])
  .filter((l) => l.key === XX_PERMIT_KEY)
  .flatMap((l) => l.transitions)
  .filter((t) => t.key === XX_ELECTION_MOVES.elect || t.key === XX_ELECTION_MOVES.amend)

const MODE_KEYS = new Set(XX_MODE_KINDS.map((k) => k.key))

function optingIn(kind: VestingKind): VestingKind {
  if (MODE_KEYS.has(kind.key)) return { ...kind, optInLater: ['fee_schedule'] }
  return kind.key === XX_VESTING_KEYS.series ? { ...kind, optInLater: ['clock_setting'] } : kind
}

const OTHER_DAYS = electionManifest.rules.filter((r) => r.key === XX_ELECTION_KEYS.otherDays)

const OTHER_REVIEW: ClockRule = {
  ...XX_VESTED_REVIEW_RULE,
  key: XX_OTHER_REVIEW_RULE,
  label: 'Review a permit of another type',
  length: { unit: 'days', fromSetting: XX_ELECTION_KEYS.otherDays },
}

const RULES: PackRule[] = [...modesManifest.rules, ...OTHER_DAYS, OTHER_REVIEW]

export const XX_ELECTION_MODES_PACK: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    lifecycles: (modesManifest.lifecycles ?? []).map((l) =>
      l.key === XX_PERMIT_KEY ? { ...l, transitions: [...l.transitions, ...ELECTION_MOVES] } : l,
    ),
    events: [
      ...(modesManifest.events ?? []),
      ...(electionManifest.events ?? []).filter((e) => e.key === XX_ELECTION_KEYS.amended),
    ],
    linkKinds: modesManifest.linkKinds,
    vestingKinds: (modesManifest.vestingKinds ?? []).map(optingIn),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
