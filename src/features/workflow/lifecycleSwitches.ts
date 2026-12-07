import type { FactCondition, OnlyWhen } from '@/features/packs/schema/factConditions'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'

type Known = boolean | null

function switchTruth(cond: FactCondition, switches: Readonly<Record<string, boolean>>): Known {
  if (cond.fact === 'switch') return (switches[cond.key] ?? false) === cond.is
  if (cond.fact !== 'atLeast') return null
  const truths = cond.of.map((c) => switchTruth(c, switches))
  if (truths.filter((t) => t === true).length >= cond.n) return true
  return truths.filter((t) => t !== false).length < cond.n ? false : null
}

export function switchesRuleOut(
  when: OnlyWhen | undefined,
  switches: Readonly<Record<string, boolean>>,
): boolean {
  if (when === undefined) return false
  return [when].flat().some((c) => switchTruth(c, switches) === false)
}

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

function issuesFromIntake(lifecycle: Lifecycle, t: LifecycleTransition): boolean {
  const intake = lifecycle.states.filter((s) => s.category === 'intake').map((s) => s.key)
  return t.purpose === 'issue' && [t.from].flat().some((from) => intake.includes(from))
}

export function issuesDirectlyOn(
  switches: Readonly<Record<string, boolean>> | undefined,
  lifecycle: Lifecycle | null,
  switchDefaults: Readonly<Record<string, boolean>>,
): boolean {
  if (lifecycle === null) return false
  const merged = { ...switchDefaults, ...switches }
  return lifecycle.transitions.some(
    (t) =>
      issuesFromIntake(lifecycle, t) &&
      (t.requiresSwitch === undefined || merged[t.requiresSwitch] === true) &&
      !switchesRuleOut(t.when, merged),
  )
}

export function switchDefaultsOf(pack: {
  switches?: readonly { key: string; default: boolean }[] | undefined
}): Record<string, boolean> {
  return Object.fromEntries((pack.switches ?? []).map((s) => [s.key, s.default]))
}
