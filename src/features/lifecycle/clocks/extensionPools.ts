import type { ExtensionPool } from '@/features/packs/schema/vocabulary/clockExtensions'

export interface PoolUse {
  ruleKey: string
  days: number
}

export function poolRemaining(
  pool: Pick<ExtensionPool, 'capDays'>,
  used: readonly PoolUse[],
  members: ReadonlySet<string>,
): number {
  const spent = used.filter((u) => members.has(u.ruleKey)).reduce((sum, u) => sum + u.days, 0)
  return Math.max(0, pool.capDays - spent)
}

export function poolMembers(
  rules: readonly { kind: string; key: string; extensionPool?: string }[],
  poolKey: string,
): ReadonlySet<string> {
  return new Set(
    rules.filter((r) => r.kind === 'clock' && r.extensionPool === poolKey).map((r) => r.key),
  )
}
