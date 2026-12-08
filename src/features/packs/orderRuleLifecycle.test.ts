import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import { orderLifecycleFor } from '@/features/enforcement/orderLifecycle'
import type { Pack } from '@/features/packs/loadPack'
import type { CeaseAndDesistRule, PackManifest } from '@/features/packs/schema'
import { PackManifestSchema } from '@/features/packs/schema/manifest'

function zoningRule(manifest: PackManifest = NH_PACK.manifest): CeaseAndDesistRule {
  const rule = manifest.rules.find((r) => r.key === 'nh.enf.cd_zoning')
  if (rule?.kind !== 'cease_and_desist') throw new TypeError('no zoning order rule')
  return rule
}

function withZoningLifecycle(lifecycle: string): PackManifest {
  const m = NH_PACK.manifest
  return {
    ...m,
    rules: m.rules.map((r) =>
      r.kind === 'cease_and_desist' && r.key === 'nh.enf.cd_zoning' ? { ...r, lifecycle } : r,
    ),
  }
}

function issuesOf(manifest: PackManifest): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

describe('the order lifecycle a cease and desist rule names', () => {
  it('names one in each NH order rule', () =>
    expect(
      NH_PACK.manifest.rules.flatMap((r) =>
        r.kind === 'cease_and_desist' ? [[r.key, r.lifecycle]] : [],
      ),
    ).toEqual([
      ['nh.enf.cd_zoning', 'nh.zoning_order'],
      ['nh.enf.cd_building', 'nh.building_order'],
    ]))

  it('pins the lifecycle the rule names, not the one its citation matches', () => {
    const manifest = withZoningLifecycle('nh.building_order')
    const pack = { ...NH_PACK.manifest, ...manifest }
    expect(orderLifecycleFor(zoningRule(manifest), pack).key).toBe('nh.building_order')
  })

  it('refuses a rule naming no declared order lifecycle', () =>
    expect(issuesOf(withZoningLifecycle('nh.enforcement'))).toContain(
      'cease_and_desist rule nh.enf.cd_zoning names nh.enforcement, which is not a declared enforcement order lifecycle',
    ))
})
