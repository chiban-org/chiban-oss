import { describe, expect, it } from 'vitest'
import type { CaseKind } from '@/features/lifecycle/caseRef'
import { packById } from '@/features/packs/registry'
import { type Lifecycle, type PackManifest, PackManifestSchema } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CITATION } from '@/test/packs/xx/citation'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

function withRuleStart(key: string, startEvent: string): PackManifest {
  const { manifest } = XX_PACK
  return {
    ...manifest,
    rules: manifest.rules.map((r) =>
      r.key === key && r.kind === 'clock' ? { ...r, startEvent } : r,
    ),
  }
}

function withoutLifecycleOf(manifest: PackManifest, kind: CaseKind): PackManifest {
  return { ...manifest, lifecycles: (manifest.lifecycles ?? []).filter((l) => l.caseKind !== kind) }
}

function withLifecycle(
  key: string,
  change: (l: Lifecycle) => Lifecycle,
  manifest: PackManifest = XX_PACK.manifest,
): PackManifest {
  return {
    ...manifest,
    lifecycles: (manifest.lifecycles ?? []).map((l) => (l.key === key ? change(l) : l)),
  }
}

function withEffects(l: Lifecycle, transition: string, effects: unknown[]): Lifecycle {
  return {
    ...l,
    transitions: l.transitions.map((t) =>
      t.key === transition ? { ...t, effects: effects as typeof t.effects } : t,
    ),
  }
}

describe('phase 5 removal', () => {
  it('has no legacy engine events', async () =>
    expect(Object.keys(await import('@/features/packs/schema/startEvents'))).not.toContain(
      'LEGACY_ENGINE_EVENTS',
    ))

  it('refuses a start event no kind emits', () =>
    expect(issuesOf(withRuleStart('xx.rtk.response', 'recommendation_made'))).toContain(
      'clock xx.rtk.response starts on event recommendation_made, which nothing emits',
    ))

  it('requires an enforcement case, inspection and records request lifecycle of every pack', () => {
    for (const kind of ['enforcement_case', 'inspection', 'records_request'] as const)
      expect(issuesOf(withoutLifecycleOf(XX_PACK.manifest, kind))).toContain(
        `lifecycles: no lifecycle for ${kind}`,
      )
  })

  it('requires a citation lifecycle of a pack with a citation rule', () => {
    expect(issuesOf(withoutLifecycleOf(XX_CITATION.manifest, 'citation'))).toContain(
      'lifecycles: no lifecycle for citation',
    )
    expect(issuesOf(XX_CITATION.manifest)).toEqual([])
  })

  it('refuses an emit_on_parent of another kind engine event', () =>
    expect(
      issuesOf(
        withLifecycle('xx.inspection', (l) =>
          withEffects(l, 'record_pass', [{ type: 'emit_on_parent', event: 'order_served' }]),
        ),
      ),
    ).toContain(
      'lifecycle xx.inspection@1: transition record_pass effect emit_on_parent emits undeclared event order_served',
    ))

  it('refuses a move_parent naming a court ruling parent transition', () =>
    expect(
      issuesOf(
        withLifecycle('xx.order_appeal', (l) =>
          withEffects(l, 'decide_annulled', [
            { type: 'move_parent', link: 'xx.order_appeal_of', transition: 'court_filing' },
          ]),
        ),
      ),
    ).toContain(
      'lifecycle xx.order@1: transition court_filing is fired by move_parent but its step type is court_ruling',
    ))

  it('keeps every real pack valid', () => {
    for (const id of ['nh', 'me', 'ky']) expect(issuesOf(packById(id).manifest)).toEqual([])
    expect(issuesOf(XX_PACK.manifest)).toEqual([])
  })
})
