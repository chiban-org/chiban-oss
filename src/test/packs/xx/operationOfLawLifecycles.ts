import type { PackRule, StatePack } from '@/features/packs/schema'
import { XX_APP_LIFECYCLES } from './appLifecycles'
import { XX_CERTIFICATION_KEY, XX_CERTIFICATION_LIFECYCLE } from './certificationLifecycle'
import {
  XX_AUTOMATIC_CONSEQUENCE,
  XX_AUTOMATIC_KEY,
  XX_REQUEST_CONSEQUENCE,
  XX_REQUEST_KEY,
} from './operationOfLaw'
import { XX_REFUSAL_KEY, XX_REFUSAL_LIFECYCLE } from './refusalLifecycle'
import { xxPackWith } from './variants'

const LIFECYCLE_OF: Readonly<Record<string, string>> = {
  'xx.building_permit': XX_REFUSAL_KEY,
  'xx.board_variance': XX_CERTIFICATION_KEY,
}

const RULE_PATCH: Readonly<Record<string, Partial<PackRule>>> = {
  [XX_AUTOMATIC_KEY]: {
    consequence: { kind: 'lifecycle_outcome', text: XX_AUTOMATIC_CONSEQUENCE.text },
    satisfiedBy: ['decision_notice_sent'],
  },
  [XX_REQUEST_KEY]: {
    consequence: { kind: 'lifecycle_outcome', text: XX_REQUEST_CONSEQUENCE.text },
    satisfiedBy: ['decided', 'issued'],
  },
}

const base = XX_APP_LIFECYCLES.manifest
const rules = base.rules.map((r) =>
  r.kind === 'clock' && Object.hasOwn(RULE_PATCH, r.key) ? { ...r, ...RULE_PATCH[r.key] } : r,
) as PackRule[]

export const XX_OPERATION_OF_LAW_LIFECYCLES: StatePack = xxPackWith({
  manifest: {
    ...base,
    classifications: base.classifications.map((c) =>
      Object.hasOwn(LIFECYCLE_OF, c.key) ? { ...c, lifecycleKey: LIFECYCLE_OF[c.key] } : c,
    ),
    rules,
    lifecycles: [...(base.lifecycles ?? []), XX_REFUSAL_LIFECYCLE, XX_CERTIFICATION_LIFECYCLE],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules }] },
})
