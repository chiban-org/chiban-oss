import { describe, expect, it } from 'vitest'
import {
  type LifecycleTransition,
  type PackManifest,
  PackManifestSchema,
} from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'

const REFUSAL =
  'lifecycle xx.enforcement@1: transition file_civil_action records a civil action, so it must be a court_ruling step offering the outcome filed'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

function withFilingAction(action: LifecycleTransition['action']): PackManifest {
  const { manifest } = XX_PACK
  return {
    ...manifest,
    lifecycles: (manifest.lifecycles ?? []).map((l) =>
      l.key !== 'xx.enforcement'
        ? l
        : {
            ...l,
            transitions: l.transitions.map((t) =>
              t.purpose === 'file_civil_action' ? { ...t, action } : t,
            ),
          },
    ),
  }
}

describe('civil action filing declaration', () => {
  it('refuses a filing move declared as a staff action, which would drop court and docket', () =>
    expect(issuesOf(withFilingAction({ type: 'staff_action' }))).toContain(REFUSAL))

  it('refuses a court ruling filing move that does not offer the outcome filed', () =>
    expect(
      issuesOf(withFilingAction({ type: 'court_ruling', outcomes: ['granted', 'denied'] })),
    ).toContain(REFUSAL))

  it('accepts a court ruling filing move that offers the outcome filed among others', () =>
    expect(
      issuesOf(withFilingAction({ type: 'court_ruling', outcomes: ['filed', 'dismissed'] })),
    ).not.toContain(REFUSAL))

  it('accepts the xx enforcement lifecycle as declared', () =>
    expect(issuesOf(XX_PACK.manifest)).toEqual([]))
})
