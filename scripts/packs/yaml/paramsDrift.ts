import type { z } from 'zod'
import { EFFECT_PARAMS } from '@/features/lifecycle/effects/params'
import { STEP_PARAMS } from '@/features/lifecycle/steps/params'
import type { PackManifest } from '@/features/packs/schema/manifest'
import { type DriftPath, driftIssues, keyDrift, type PathIssue } from './keyDrift'

type Spec = { type: string }
type Table = Readonly<Record<string, z.ZodType>>

function specIssues(table: Table, spec: Spec, at: DriftPath): PathIssue[] {
  const schema = new Map(Object.entries(table)).get(spec.type)
  const parsed = schema?.safeParse(spec)
  if (parsed?.success !== true) return []
  return driftIssues(keyDrift(spec, parsed.data)).map((issue) => ({
    ...issue,
    path: [...at, ...issue.path],
  }))
}

function effectIssues(specs: readonly Spec[] | undefined, at: DriftPath): PathIssue[] {
  return (specs ?? []).flatMap((spec, i) => specIssues(EFFECT_PARAMS, spec, [...at, i]))
}

export function paramsDriftIssues(manifest: PackManifest): PathIssue[] {
  const lifecycles = (manifest.lifecycles ?? []).flatMap((l, i) =>
    l.transitions.flatMap((t, j) => {
      const at = ['manifest', 'lifecycles', i, 'transitions', j]
      return [
        ...specIssues(STEP_PARAMS, t.action, [...at, 'action']),
        ...effectIssues(t.effects, [...at, 'effects']),
      ]
    }),
  )
  const holds = (manifest.holdKinds ?? []).flatMap((h, i) => [
    ...effectIssues(h.onPlace, ['manifest', 'holdKinds', i, 'onPlace']),
    ...effectIssues(h.onRelease, ['manifest', 'holdKinds', i, 'onRelease']),
  ])
  return [...lifecycles, ...holds]
}
