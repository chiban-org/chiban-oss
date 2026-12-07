import type { HoldKind, StatePack } from '@/features/packs/schema'
import { XX_BP_VALIDITY, XX_BP_VALIDITY_KEY } from './eventRules'
import { XX_PACK } from './index'
import { XX_PERMIT_KEY } from './permitLifecycle'
import {
  withoutBaseSuspension,
  XX_BASE_SUSPENSION_KIND,
  XX_PERMIT_SUSPENSION,
  XX_SUSPENSION_HOLD_MOVES,
} from './permitSuspension'
import { xxPackWith } from './variants'

export { XX_PERMIT_SUSPENSION }

export const XX_PERMIT_SUSPENSION_KIND: HoldKind = {
  ...XX_BASE_SUSPENSION_KIND,
  pausesClocks: [XX_BP_VALIDITY_KEY],
}

const RULES = [...XX_PACK.manifest.rules, XX_BP_VALIDITY]

export const XX_SUSPENSION_HOLD_PACK: StatePack = xxPackWith({
  roles: { holds: { appealSuspension: XX_PERMIT_SUSPENSION, enforcementSuspension: null } },
  manifest: {
    rules: RULES,
    lifecycles: (XX_PACK.manifest.lifecycles ?? []).map((l) =>
      l.key === XX_PERMIT_KEY
        ? { ...l, transitions: [...l.transitions, ...XX_SUSPENSION_HOLD_MOVES] }
        : l,
    ),
    holdKinds: [
      ...withoutBaseSuspension(XX_PACK.manifest.holdKinds ?? []),
      XX_PERMIT_SUSPENSION_KIND,
    ],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
