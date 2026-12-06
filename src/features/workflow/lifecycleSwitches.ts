import type { Lifecycle } from '@/features/packs/schema/lifecycle'

function switchFactKeys(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(switchFactKeys)
  if (typeof node !== 'object' || node === null) return []
  const record = node as Record<string, unknown>
  const own =
    record.fact === 'switch' && typeof record.key === 'string' ? [record.key] : ([] as string[])
  return [...own, ...Object.values(record).flatMap(switchFactKeys)]
}

export function switchKeysOf(lifecycle: Lifecycle): string[] {
  const keys = lifecycle.transitions.flatMap((t) => [
    ...(t.requiresSwitch === undefined ? [] : [t.requiresSwitch]),
    ...switchFactKeys(t.when),
    ...switchFactKeys(t.operationOfLaw),
  ])
  return [...new Set(keys)]
}

export function directIssueSwitchOf(lifecycle: Lifecycle): string | null {
  const found = lifecycle.transitions.find(
    (t) =>
      t.purpose === 'issue' &&
      t.requiresSwitch !== undefined &&
      [t.from].flat().includes(lifecycle.initial),
  )
  return found?.requiresSwitch ?? null
}

export function switchDefaultsOf(pack: {
  switches?: readonly { key: string; default: boolean }[] | undefined
}): Record<string, boolean> {
  return Object.fromEntries((pack.switches ?? []).map((s) => [s.key, s.default]))
}
