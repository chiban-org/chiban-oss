import type { HoldKind, StatePack } from '@/features/packs/schema'
import { XX_BP_VALIDITY, XX_BP_VALIDITY_KEY } from './eventRules'
import { XX_PACK } from './index'
import {
  withoutBaseSuspension,
  XX_BASE_SUSPENSION_KIND,
  XX_PERMIT_SUSPENSION,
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
    holdKinds: [
      ...withoutBaseSuspension(XX_PACK.manifest.holdKinds ?? []),
      XX_PERMIT_SUSPENSION_KIND,
    ],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
