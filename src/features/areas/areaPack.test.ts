import { describe, expect, it } from 'vitest'
import { type PackManifest, PackManifestSchema } from '@/features/packs/schema'
import { XX_AREAS, XX_ETJ_RELEASE } from '@/test/packs/xx/areas'

function issuesOf(manifest: PackManifest): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

function withReleaseTo(areaKind: string): PackManifest {
  const m = XX_AREAS.manifest
  return {
    ...m,
    lifecycles: (m.lifecycles ?? []).map((l) =>
      l.key !== XX_ETJ_RELEASE
        ? l
        : {
            ...l,
            transitions: l.transitions.map((t) =>
              t.key === 'grant' ? { ...t, effects: [{ type: 'set_parcel_area', areaKind }] } : t,
            ),
          },
    ),
  }
}

describe('the xx jurisdiction areas', () => {
  it('declare a valid manifest', () => expect(issuesOf(XX_AREAS.manifest)).toEqual([]))

  it('refuses a set_parcel_area effect naming an area the pack does not declare', () =>
    expect(issuesOf(withReleaseTo('xx.nowhere'))).toEqual([
      'lifecycle xx.etj_release@1: transition grant effect set_parcel_area names area xx.nowhere, which the pack does not declare',
    ]))

  it('refuses areas without a default area', () => {
    const { defaultArea: _dropped, ...rest } = XX_AREAS.manifest
    expect(issuesOf(rest)).toEqual(['areaKinds needs a defaultArea for a parcel no area names'])
  })
})
