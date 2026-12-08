import { describe, expect, it } from 'vitest'
import { withPackForTest } from '@/features/packs/registry'
import { isBuildingPermit } from '@/features/packs/roles'
import { KY_PACK } from './index'
import { KY_PACK_MANIFEST } from './manifest'

function classificationOf(key: string) {
  const found = KY_PACK_MANIFEST.classifications.find((c) => c.key === key)
  if (found === undefined) throw new Error(`no classification ${key}`)
  return found
}

function optionOf(key: string) {
  const found = KY_PACK_MANIFEST.localOptions.options.find((o) => o.key === key)
  if (found === undefined) throw new Error(`no option ${key}`)
  return found
}

describe('Kentucky building permits', () => {
  it('treats both permit kinds as building permits', () => {
    withPackForTest(KY_PACK, () => {
      expect(isBuildingPermit('ky.bp_commercial')).toBe(true)
      expect(isBuildingPermit('ky.bp_single_family')).toBe(true)
    })
    expect(KY_PACK_MANIFEST.roles.rules.buildingPermitDecision).toBeNull()
    for (const key of ['ky.bp_commercial', 'ky.bp_single_family']) {
      expect(classificationOf(key).directIssueAllowed).toBe(true)
      expect(classificationOf(key).boardKind).toBeNull()
      expect(classificationOf(key).appealRights).toContain('KRS 198B.070')
      expect(classificationOf(key).appealRights).toContain('Board of Adjustment within 30 days')
    }
  })

  it('keeps single-family permits off until the town adopts them', () => {
    expect(optionOf('single_family_permits')).toMatchObject({
      kind: 'on_off',
      default: false,
      gates: { classifications: ['ky.bp_single_family'], provisionKinds: [] },
      citation: { label: 'KRS 198B.060(1), (8)' },
    })
  })

  it('lists every KRS 198B.060(2) route as an answer', () => {
    const determination = KY_PACK_MANIFEST.determinations.find(
      (d) => d.key === 'ky.state_plan_review',
    )
    expect(determination?.label).toBe('State plan review')
    expect(determination?.citation.label).toBe('KRS 198B.060(2)')
    expect(determination?.answers.map((a) => [a.key, a.satisfies, a.requires])).toEqual([
      ['local_church', false, null],
      ['local_building', false, null],
      ['local_by_agreement', false, 'reason'],
      ['state_review', true, 'reference'],
    ])
    expect(determination?.answers[2]?.label).toBe(
      "Local review under the town's written agreement with the Department of Housing, Buildings and Construction (KRS 198B.060(2)(c), (5))",
    )
  })

  it('asks plan review on commercial permits only', () => {
    expect(classificationOf('ky.bp_commercial').determinationKeys).toEqual(['ky.state_plan_review'])
    expect(classificationOf('ky.bp_single_family').determinationKeys).toBeUndefined()
  })

  it('declares the plan review agreement option with an empty gate', () => {
    const option = optionOf('expanded_plan_review')
    expect(option).toMatchObject({
      kind: 'on_off',
      default: false,
      label: 'The town has a written plan review agreement with the state',
      citation: { label: 'KRS 198B.060(2)(c), (5)' },
      gates: { classifications: [], provisionKinds: [] },
    })
    expect(option.help).toContain('agreement')
  })
})
