import type { PackManifest, PackRule, StatePack } from '@/features/packs/schema'
import { XX_HOOK_ANSWER_KEY, XX_HOOK_PACK } from './hookLifecycle'
import { withBaseSuspension } from './permitSuspension'

export function hookPackWith(
  rules: (rule: PackRule) => PackRule,
  manifest: Partial<PackManifest> = {},
): StatePack {
  const next = XX_HOOK_PACK.manifest.rules.map(rules)
  return {
    ...XX_HOOK_PACK,
    manifest: {
      ...XX_HOOK_PACK.manifest,
      rules: next,
      ...manifest,
      holdKinds: withBaseSuspension(manifest.holdKinds ?? XX_HOOK_PACK.manifest.holdKinds ?? []),
    },
    ruleAreas: [{ title: 'All rules', rules: next }],
  }
}

export const ANSWER_SIXTY_DAYS = hookPackWith((r) =>
  r.key === XX_HOOK_ANSWER_KEY && r.kind === 'clock'
    ? { ...r, length: { unit: 'days', value: 60 } }
    : r,
)
