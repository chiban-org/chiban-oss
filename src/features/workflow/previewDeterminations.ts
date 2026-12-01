import { packDeterminations } from '@/features/determinations/declared'
import { loadPack } from '@/features/packs/loadPack'
import { clockFactConditions } from '@/features/packs/schema/clockFacts'

export function previewDeterminations(): readonly { key: string; label: string }[] {
  const named = new Set(
    loadPack().rules.flatMap((rule) =>
      rule.kind === 'clock'
        ? clockFactConditions(rule).flatMap((c) => (c.fact === 'determination' ? [c.key] : []))
        : [],
    ),
  )
  return packDeterminations()
    .filter((d) => named.has(d.key))
    .map((d) => ({ key: d.key, label: d.label }))
}
