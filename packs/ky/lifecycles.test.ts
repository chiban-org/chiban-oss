import { describe, expect, it } from 'vitest'
import { isApplicationClassification } from '@/features/applications/applicationTypeSchema'
import { withPackForTest } from '@/features/packs/registry'
import { PackManifestSchema } from '@/features/packs/schema'
import { validateWorkflow } from '@/features/workflow/validateWorkflow'
import { coreNamedMismatches, lifecycleOfType } from '@/test/lifecycleParity'
import { KY_PACK } from './index'

const APPLICATIONS = KY_PACK.manifest.classifications.filter((c) =>
  withPackForTest(KY_PACK, () => isApplicationClassification(c.key)),
)

function classificationOf(key: string | undefined) {
  return KY_PACK.manifest.classifications.find((c) => c.key === key)
}

describe('Kentucky lifecycles', () => {
  it('validates', () => {
    const parsed = PackManifestSchema.safeParse(KY_PACK.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })

  it('names a lifecycle for every application classification', () =>
    expect(
      APPLICATIONS.filter((c) => c.lifecycleKey === undefined && c.lifecycleBy === undefined).map(
        (c) => c.key,
      ),
    ).toEqual([]))

  it('keeps the state labels the pins show', () =>
    expect(KY_PACK.manifest.lifecycles?.flatMap((l) => l.states.map((s) => s.label))).toEqual(
      expect.arrayContaining([
        'Submitted',
        'Under review',
        'Decided',
        'Issued',
        'Closed',
        'Denied',
        'Withdrawn',
        'Expired',
      ]),
    ))

  it('gives every core-named state its core category', () =>
    expect(coreNamedMismatches(KY_PACK)).toEqual([]))

  it('keeps every starter publishable against its lifecycle', () =>
    expect(
      KY_PACK.starters.flatMap((s) => {
        const classification = classificationOf(s.applicationType.classification)
        if (classification === undefined) throw new Error(`no classification for ${s.id}`)
        return validateWorkflow(
          s.applicationType.workflow,
          classification,
          lifecycleOfType(KY_PACK, classification) ?? null,
          Object.fromEntries((KY_PACK.manifest.switches ?? []).map((w) => [w.key, w.default])),
        )
      }),
    ).toEqual([]))

  it('declares the direct issue switch off by default', () =>
    expect(KY_PACK.manifest.switches).toEqual([
      { key: 'ky.direct_issue', label: 'Issue at the counter without review', default: false },
    ]))

  it('declares purpose withdraw on both map amendment withdrawals', () =>
    expect(
      KY_PACK.manifest.lifecycles
        ?.find((l) => l.key === 'ky.map_amendment')
        ?.transitions.filter((t) => t.purpose === 'withdraw')
        .map((t) => t.key),
    ).toEqual(['withdraw', 'withdraw_by_applicant']))
})
