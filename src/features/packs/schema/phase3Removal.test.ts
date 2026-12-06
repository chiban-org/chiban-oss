import { describe, expect, it } from 'vitest'
import {
  type ClockRule,
  ClockRuleSchema,
  ConsequenceSchema,
  LEGACY_ENGINE_EVENTS,
  PackManifestSchema,
} from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CERTIFICATE_KEY, XX_FOLLOW_UPS } from '@/test/packs/xx/followUps'

const EXPECTED_LEGACY_AFTER_PHASE_3 = [
  'acceptance_meeting_set',
  'administrative_decision',
  'board_vote',
  'citation_hearing_scheduled',
  'citation_issued',
  'commission_tie_vote',
  'cure_notice_sent',
  'decision_filed',
  'final_action_taken',
  'final_approval',
  'final_order_entered',
  'final_written_approval',
  'hearing_held',
  'judgment_entered',
  'legislative_review_requested',
  'order_served',
  'project_final_approval',
  'recommendation_made',
  'regional_impact_notice_mailed',
  'rehearing_vote',
  'review_hearing_scheduled',
  'rtk_request_received',
  'rtk_time_statement',
]

const FOLLOW_UP_DECIDED_ISSUE = `role rules.restrictionCertificate names ${XX_CERTIFICATE_KEY}, which must not be met by decided`

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

function withFollowUpSatisfiedBy(satisfiedBy: ClockRule['satisfiedBy']) {
  const { manifest } = XX_FOLLOW_UPS
  return {
    ...manifest,
    rules: manifest.rules.map((r) =>
      r.key === XX_CERTIFICATE_KEY && r.kind === 'clock' ? { ...r, satisfiedBy } : r,
    ),
  }
}

function withClock(key: string, patch: Partial<ClockRule>) {
  const { manifest } = XX_PACK
  return {
    ...manifest,
    rules: manifest.rules.map((r) =>
      r.key === key && r.kind === 'clock' ? { ...r, ...patch } : r,
    ),
  }
}

describe('phase 3 removals', () => {
  it('has no satisfier flags', () =>
    expect(Object.keys(ClockRuleSchema.shape)).not.toEqual(
      expect.arrayContaining([
        'satisfiedByDecision',
        'satisfiedByInspection',
        'satisfiedByCompletion',
      ]),
    ))

  it('has none of the three flags', () => {
    const keys = Object.keys(ClockRuleSchema.shape)
    expect(keys).not.toContain('satisfiedByDecision')
    expect(keys).not.toContain('satisfiedByInspection')
    expect(keys).not.toContain('satisfiedByCompletion')
  })

  it('has no decision or decision notice satisfier on a by-law consequence', () =>
    expect(
      ConsequenceSchema.options.some((o) => Object.keys(o.shape).includes('satisfiedBy')),
    ).toBe(false))

  it('keeps every legacy event that still has an engine emitter, and only those', () =>
    expect([...LEGACY_ENGINE_EVENTS].sort()).toEqual(EXPECTED_LEGACY_AFTER_PHASE_3))

  it('refuses decided on a follow-up clock', () =>
    expect(issuesOf(withFollowUpSatisfiedBy(['decided']))).toContain(FOLLOW_UP_DECIDED_ISSUE))

  it('refuses decided in an allOf satisfier on a follow-up clock', () =>
    expect(
      issuesOf(withFollowUpSatisfiedBy({ allOf: ['decided', 'final_action_taken'] })),
    ).toContain(FOLLOW_UP_DECIDED_ISSUE))

  it('refuses an inspection-met clock that does not start at issuance', () =>
    expect(issuesOf(withClock('xx.bp.decision', { satisfiedBy: ['inspection_passed'] }))).toContain(
      'clock xx.bp.decision is met by inspection_passed and must start at permit_issued or issued',
    ))

  it('refuses a completion-met clock that does not start at receipt', () =>
    expect(
      issuesOf(withClock('xx.bp.decision', { satisfiedBy: ['application_completed'] })),
    ).toContain(
      'clock xx.bp.decision is met by application_completed and must start at application_received or received',
    ))
})
