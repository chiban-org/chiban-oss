import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { type Lifecycle, PackManifestSchema, type StateCategory } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const INSPECTION_ACT = {
  label: 'Vellmora Inspection Act 3',
  url: 'https://laws.example/vellmora/inspection-act',
}

function inspectionFailedAs(category: StateCategory) {
  const recategorised = (l: Lifecycle): Lifecycle =>
    l.caseKind !== 'inspection'
      ? l
      : {
          ...l,
          states: l.states.map((s) => (s.key === 'failed' ? { ...s, category } : s)),
          transitions: l.transitions.map((t) =>
            t.key === 'record_fail' ? { ...t, citation: INSPECTION_ACT } : t,
          ),
        }
  return {
    ...XX_LIFECYCLE.manifest,
    lifecycles: (XX_LIFECYCLE.manifest.lifecycles ?? []).map(recategorised),
  }
}

describe('inspection state categories', () => {
  it.each(['nh', 'me', 'ky'])('adds no issue to the %s pack', (id) =>
    expect(issuesOf(packById(id).manifest)).toEqual([]))

  it('refuses a failed inspection state in closed_denied', () =>
    expect(issuesOf(inspectionFailedAs('closed_denied'))).toContain(
      'lifecycle xx.inspection@1: state failed has category closed_denied, which an inspection cannot take (intake, open, closed_approved or closed_other)',
    ))
})
