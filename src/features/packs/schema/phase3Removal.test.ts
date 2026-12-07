import { describe, expect, it } from 'vitest'
import { ApplicationTypeBodySchema } from '@/features/applications/applicationTypeSchema'
import { withPackForTest } from '@/features/packs/registry'
import {
  type ClockRule,
  ClockRuleSchema,
  ConsequenceSchema,
  LEGACY_ENGINE_EVENTS,
  PackManifestSchema,
  type ProceedingClassification,
  ProceedingClassificationSchema,
} from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CERTIFICATE_KEY, XX_FOLLOW_UPS } from '@/test/packs/xx/followUps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE } from '@/test/packs/xx/mapAmendmentRules'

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

function withClassification(key: string, patch: Partial<ProceedingClassification>) {
  const { manifest } = XX_PACK
  return {
    ...manifest,
    classifications: manifest.classifications.map((c) => (c.key === key ? { ...c, ...patch } : c)),
  }
}

function withBarOption(option: string) {
  const { manifest } = XX_MAP_AMENDMENT
  return {
    ...manifest,
    lifecycles: (manifest.lifecycles ?? []).map((l) => ({
      ...l,
      transitions: l.transitions.map((t) => ({
        ...t,
        effects: t.effects?.map((e) =>
          e.type === 'resubmission_bar'
            ? { ...e, appliesWhen: { fact: 'localOption', option, is: true } }
            : e,
        ),
      })),
    })),
  }
}

function parsedType(body: unknown) {
  return withPackForTest(XX_MAP_AMENDMENT, () => ApplicationTypeBodySchema.safeParse(body))
}

function typeIssuePaths(body: unknown): string[] {
  const parsed = parsedType(body)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'))
}

describe('phase 3 removals', () => {
  it('requires a lifecycle on every application classification', () =>
    expect(
      issuesOf(withClassification('xx.building_permit', { lifecycleKey: undefined })),
    ).toContain(
      'classification xx.building_permit: an application classification must name a lifecycle',
    ))

  it('no longer offers final_action as a closing rule', () =>
    expect(
      typeIssuePaths({
        ...XX_MA_TYPE,
        workflow: { ...XX_MA_TYPE.workflow, closesOn: 'final_action' },
      }),
    ).toContain('workflow.closesOn'))

  it('requires a classification on every application type', () =>
    expect(typeIssuePaths({ ...XX_MA_TYPE, classification: undefined })).toContain(
      'classification',
    ))

  it('keeps no direct issue flag on a workflow', () => {
    const parsed = parsedType({
      ...XX_MA_TYPE,
      workflow: { ...XX_MA_TYPE.workflow, allowsDirectIssue: true },
    })
    expect(parsed.success && Object.keys(parsed.data.workflow)).not.toContain('allowsDirectIssue')
  })

  it('has no by_operation_of_law consequence', () =>
    expect(
      ConsequenceSchema.safeParse({
        kind: 'by_operation_of_law',
        text: 'Failure to decide within the period is a refusal.',
        trigger: 'automatic',
        result: 'refused',
        showsOutcomeAndAppeal: true,
      }).success,
    ).toBe(false))

  it('has no resubmission bar on a classification', () =>
    expect(Object.keys(ProceedingClassificationSchema.shape)).not.toContain('resubmissionBar'))

  it('checks the local option a resubmission bar effect names', () => {
    expect(issuesOf(withBarOption('map_amendment_resubmission_bar'))).toEqual([])
    expect(issuesOf(withBarOption('no_such_option'))).toContainEqual(
      expect.stringContaining('localOption names unknown option no_such_option'),
    )
  })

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
