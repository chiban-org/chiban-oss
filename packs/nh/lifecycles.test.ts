import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { validateWorkflow } from '@/features/workflow/validateWorkflow'
import { coreNamedMismatches, lifecycleOfType } from '@/test/lifecycleParity'

const ENFORCEMENT = new Set(NH_PACK.manifest.roles.classifications.enforcement)
const APPLICATIONS = NH_PACK.manifest.classifications.filter((c) => !ENFORCEMENT.has(c.key))

function classificationOf(key: string | undefined) {
  const found = NH_PACK.manifest.classifications.find((c) => c.key === key)
  if (found === undefined) throw new Error(`no classification ${key}`)
  return found
}

describe('nh lifecycles', () => {
  it('validates', () => {
    const parsed = PackManifestSchema.safeParse(NH_PACK.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })

  it('names a lifecycle for every application classification', () =>
    expect(
      APPLICATIONS.filter((c) => c.lifecycleKey === undefined && c.lifecycleBy === undefined).map(
        (c) => c.key,
      ),
    ).toEqual([]))

  it('keeps the state labels the pins show', () =>
    expect(
      (NH_PACK.manifest.lifecycles ?? []).flatMap((l) => l.states.map((s) => s.label)),
    ).toEqual(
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

  it('labels a suspended permit as the appeal suspension rule does, through the hold', () => {
    const rule = NH_PACK.manifest.rules.find((r) => r.key === 'nh.appeal.suspension')
    const hold = (NH_PACK.manifest.holdKinds ?? []).find(
      (k) => k.key === NH_PACK.manifest.roles.holds.appealSuspension,
    )
    expect([hold?.label, hold?.statusLabel, hold?.portalStatusLabel]).toEqual([
      rule?.label,
      rule?.label,
      rule?.label,
    ])
  })

  it('declares no suspended state, so suspension is only the hold', () =>
    expect(
      (NH_PACK.manifest.lifecycles ?? []).flatMap((l) =>
        l.states.filter((s) => s.key === 'suspended').map(() => l.key),
      ),
    ).toEqual([]))

  it('gives every core-named state its core category', () =>
    expect(coreNamedMismatches(NH_PACK)).toEqual([]))

  it('keeps every starter publishable against its lifecycle', () =>
    expect(
      NH_PACK.starters.flatMap((s) =>
        validateWorkflow(
          s.applicationType.workflow,
          classificationOf(s.applicationType.classification),
          lifecycleOfType(NH_PACK, classificationOf(s.applicationType.classification)) ?? null,
          { 'nh.direct_issue': false },
        ),
      ),
    ).toEqual([]))

  it('cites RSA 155-A:4 IX for building permits and the town rule for the other permits', () => {
    const citationsOf = (key: string) => {
      const lifecycle = lifecycleOfType(NH_PACK, classificationOf(key))
      return ['decide', 'refuse_at_intake'].map(
        (move) => lifecycle?.transitions.find((t) => t.key === move)?.citation,
      )
    }
    const statute = {
      label: 'RSA 155-A:4 IX',
      url: 'https://gc.nh.gov/rsa/html/XII/155-A/155-A-4.htm',
    }
    const town = { label: 'Town rule', url: null }
    expect(
      Object.fromEntries(
        [
          'nh.building_permit',
          'nh.trade_permit',
          'nh.local_zoning_permit',
          'nh.local_permit_other',
        ].map((key) => [key, citationsOf(key)]),
      ),
    ).toEqual({
      'nh.building_permit': [statute, statute],
      'nh.trade_permit': [town, town],
      'nh.local_zoning_permit': [town, town],
      'nh.local_permit_other': [town, town],
    })
  })

  it('declares the direct issue switch off by default', () =>
    expect(NH_PACK.manifest.switches).toEqual([
      { key: 'nh.direct_issue', label: 'Issue at the counter without review', default: false },
    ]))
})
