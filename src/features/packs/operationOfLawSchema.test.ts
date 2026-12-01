import { ME_PACK_MANIFEST } from '@packs/me/manifest'
import { NH_PACK_MANIFEST } from '@packs/nh/manifest'
import { describe, expect, it } from 'vitest'
import { type ClockConsequence, type ClockRule, PackManifestSchema } from '@/features/packs/schema'
import { XX_PACK_MANIFEST } from '@/test/packs/xx/manifest'
import { XX_OPERATION_OF_LAW } from '@/test/packs/xx/operationOfLaw'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const MAINE = {
  kind: 'by_operation_of_law',
  text: 'Silence is a refusal.',
  trigger: 'automatic',
  result: 'refused',
  satisfiedBy: 'decision_notice',
  showsOutcomeAndAppeal: true,
} as const

function xxWith(consequence: unknown, overrides: Partial<ClockRule> = {}): unknown {
  const rules = XX_PACK_MANIFEST.rules.map((r) =>
    r.key === 'xx.bp.decision' && r.kind === 'clock'
      ? { ...r, ...overrides, consequence: consequence as ClockConsequence }
      : r,
  )
  return { ...XX_PACK_MANIFEST, rules }
}

describe('by_operation_of_law consequence', () => {
  it.each([
    'deemed_refused',
    'selectmen_certification',
  ])('no longer parses the %s consequence', (kind) => {
    expect(issuesOf(xxWith({ kind, text: 'Old.' }))).not.toEqual([])
  })

  it('accepts the nh manifest', () => expect(issuesOf(NH_PACK_MANIFEST)).toEqual([]))
  it('accepts a Maine-shaped automatic refusal', () => {
    expect(issuesOf(xxWith(MAINE))).toEqual([])
  })

  it('accepts an automatic refusal met by a decision with no outcome shown', () => {
    expect(
      issuesOf(xxWith({ ...MAINE, satisfiedBy: 'decision', showsOutcomeAndAppeal: false })),
    ).toEqual([])
  })

  it('accepts an on-request approval met by a decision', () => {
    expect(
      issuesOf(
        xxWith({
          ...MAINE,
          trigger: 'on_request',
          result: 'approved',
          satisfiedBy: 'decision',
          showsOutcomeAndAppeal: false,
        }),
      ),
    ).toEqual([])
  })

  it('refuses automatic approval as not supported yet', () => {
    expect(issuesOf(xxWith({ ...MAINE, result: 'approved' }))).toContain(
      'clock xx.bp.decision: by_operation_of_law with trigger automatic and result approved is not supported yet',
    )
  })

  it('refuses recommendation_final under either trigger as not supported yet', () => {
    expect(issuesOf(xxWith({ ...MAINE, result: 'recommendation_final' }))).toContain(
      'clock xx.bp.decision: by_operation_of_law with trigger automatic and result recommendation_final is not supported yet',
    )
    expect(
      issuesOf(
        xxWith({
          ...MAINE,
          trigger: 'on_request',
          result: 'recommendation_final',
          satisfiedBy: 'decision',
          showsOutcomeAndAppeal: false,
        }),
      ),
    ).toContain(
      'clock xx.bp.decision: by_operation_of_law with trigger on_request and result recommendation_final is not supported yet',
    )
  })

  it('refuses an on-request refusal as not supported yet', () => {
    expect(
      issuesOf(
        xxWith({
          ...MAINE,
          trigger: 'on_request',
          satisfiedBy: 'decision',
          showsOutcomeAndAppeal: false,
        }),
      ),
    ).toContain(
      'clock xx.bp.decision: by_operation_of_law with trigger on_request and result refused is not supported yet',
    )
  })

  it('refuses an on-request outcome that shows itself or waits on a notice as not supported yet', () => {
    const request = { ...MAINE, trigger: 'on_request', result: 'approved' } as const
    expect(
      issuesOf(xxWith({ ...request, satisfiedBy: 'decision', showsOutcomeAndAppeal: true })),
    ).toContain(
      'clock xx.bp.decision: by_operation_of_law with trigger on_request and showsOutcomeAndAppeal is not supported yet',
    )
    expect(
      issuesOf(
        xxWith({ ...request, satisfiedBy: 'decision_notice', showsOutcomeAndAppeal: false }),
      ),
    ).toContain(
      'clock xx.bp.decision: by_operation_of_law with trigger on_request and satisfiedBy decision_notice is not supported yet',
    )
  })

  it('refuses by_operation_of_law on a clock that is not action_due', () => {
    expect(issuesOf(xxWith(MAINE, { clockType: 'filing_window' }))).toContain(
      'clock xx.bp.decision is by_operation_of_law and must be an action_due clock',
    )
  })

  it('refuses a by_operation_of_law consequence missing a parameter', () => {
    const { trigger: _trigger, ...noTrigger } = MAINE
    expect(issuesOf(xxWith(noTrigger))).not.toEqual([])
  })
})

describe('shipped manifests', () => {
  it('accepts the me manifest and the operation-of-law variant', () => {
    expect(issuesOf(ME_PACK_MANIFEST)).toEqual([])
    expect(issuesOf(XX_OPERATION_OF_LAW.manifest)).toEqual([])
  })
})
