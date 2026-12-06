import { NH_PACK } from '@packs/nh'
import type { PackRule, StatePack } from '@/features/packs/schema'

function withoutLifecycleOutcome(rule: PackRule): PackRule {
  return rule.kind === 'clock' && rule.consequence.kind === 'lifecycle_outcome'
    ? { ...rule, consequence: { kind: 'none_stated', text: rule.consequence.text } }
    : rule
}

export const NH_CORE_VARIANT: StatePack = {
  ...NH_PACK,
  manifest: {
    ...NH_PACK.manifest,
    classifications: NH_PACK.manifest.classifications.map(
      ({ lifecycleKey: _lifecycleKey, ...rest }) => rest,
    ),
    lifecycles: [],
    switches: [],
    rules: NH_PACK.manifest.rules.map(withoutLifecycleOutcome),
  },
}
