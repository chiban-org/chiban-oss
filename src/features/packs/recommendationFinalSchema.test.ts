import { describe, expect, it } from 'vitest'
import {
  operationOfLawEffects,
  recommendationFinalBody,
} from '@/features/clocks/operationOfLawRule'
import { keysSatisfiedByRecommendation } from '@/features/clocks/ruleEngine'
import { type ClockRule, PackManifestSchema } from '@/features/packs/schema'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_LEGISLATIVE_CONSEQUENCE } from '@/test/packs/xx/mapAmendmentRules'

const LEGISLATIVE = XX_MA_LEGISLATIVE_CONSEQUENCE

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

function withRule(key: string, patch: Partial<ClockRule>): unknown {
  const manifest = XX_MAP_AMENDMENT.manifest
  return {
    ...manifest,
    rules: manifest.rules.map((r) =>
      r.key === key && r.kind === 'clock' ? { ...r, ...patch } : r,
    ),
  }
}

function effectsOf(key: string) {
  return operationOfLawEffects(XX_MAP_AMENDMENT.manifest.rules.find((r) => r.key === key))
}

describe('the recommendation_final consequence', () => {
  it('accepts the map amendment variant', () =>
    expect(issuesOf(XX_MAP_AMENDMENT.manifest)).toEqual([]))

  it('refuses recommendation_final that hides its outcome', () =>
    expect(
      issuesOf(
        withRule('xx.ma.legislative', {
          consequence: { ...LEGISLATIVE, showsOutcomeAndAppeal: false },
        }),
      ),
    ).toContain('clock xx.ma.legislative: recommendation_final must show its outcome and appeal'))

  it('refuses recommendation_final on a length that is not plain days', () =>
    expect(
      issuesOf(withRule('xx.ma.legislative', { length: { unit: 'months', value: 3 } })),
    ).toContain('clock xx.ma.legislative: recommendation_final needs a plain days length'))

  it('refuses a review request satisfier on another result', () =>
    expect(
      issuesOf(
        withRule('xx.ma.legislative', {
          consequence: {
            ...LEGISLATIVE,
            result: 'refused',
            satisfiedBy: 'legislative_review_request',
          },
        }),
      ),
    ).toContain(
      'clock xx.ma.legislative: satisfiedBy legislative_review_request needs result recommendation_final',
    ))

  it('still refuses on_request recommendation_final', () =>
    expect(
      issuesOf(
        withRule('xx.ma.legislative', { consequence: { ...LEGISLATIVE, trigger: 'on_request' } }),
      ),
    ).toContain(
      'clock xx.ma.legislative: by_operation_of_law with trigger on_request and result recommendation_final is not supported yet',
    ))

  it('reads the body each outcome belongs to', () => {
    expect(recommendationFinalBody(effectsOf('xx.ma.legislative'))).toBe('legislative')
    expect(recommendationFinalBody(effectsOf('xx.ma.review_window'))).toBe('commission')
    expect(recommendationFinalBody(effectsOf('xx.bp.decision'))).toBeNull()
  })

  it('lists the clocks a recommendation satisfies', () =>
    expect(keysSatisfiedByRecommendation(XX_MAP_AMENDMENT.manifest.rules)).toEqual([
      'xx.ma.commission',
      'xx.ma.tie',
    ]))
})
