import { describe, expect, it } from 'vitest'
import { REVIEW_REQUEST, REVIEW_REQUESTERS } from '@/features/lifecycle/steps/staffSteps'
import { packById } from '@/features/packs/registry'
import {
  ClockRuleSchema,
  type Lifecycle,
  type LifecycleTransition,
  type PackManifest,
  PackManifestSchema,
} from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { XX_BY_PROCEDURE, xxChoiceManifest } from '@/test/packs/xx/lifecycleChoice'
import { XX_SR_DECISION_KEY, XX_SR_RULES } from '@/test/packs/xx/lifecycleRules'
import { mapTransition, xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const L = 'lifecycle xx.review_process@1:'

function patched(...changes: ((l: Lifecycle) => Lifecycle)[]): PackManifest {
  return xxLifecycleWith((l) => changes.reduce((acc, change) => change(acc), l)).manifest
}

function onTransition(key: string, patch: Partial<LifecycleTransition>): PackManifest {
  return patched(mapTransition(key, patch))
}

const REQUEST = {
  requested_on: '2027-07-19',
  requested_by: REVIEW_REQUESTERS[0],
  requester_name: 'Ada Pellow',
}

function requestPayload(extra: Record<string, unknown>) {
  return REVIEW_REQUEST.payloadSchema({ type: 'review_request' }).safeParse({
    ...REQUEST,
    ...extra,
  })
}

describe('phase 3 pack contract', () => {
  it('accepts a purpose on a transition', () =>
    expect(issuesOf(onTransition('take_up', { purpose: 'accept' }))).toEqual([]))

  it('refuses two transitions with one purpose from one state', () =>
    expect(
      issuesOf(
        patched(
          mapTransition('take_up', { purpose: 'accept' }),
          mapTransition('abandon', { purpose: 'accept', actors: ['official'] }),
        ),
      ),
    ).toContain(`${L} transitions take_up and abandon share purpose accept from lodged`))

  it('lets staff and applicant withdrawal share a purpose', () =>
    expect(
      issuesOf(
        patched(
          mapTransition('take_up', { purpose: 'accept' }),
          mapTransition('abandon', { purpose: 'accept', actors: ['applicant'] }),
        ),
      ),
    ).toEqual([]))

  it('lets an engine-only purpose name operation of law without a spec', () =>
    expect(
      issuesOf(onTransition('abandon', { purpose: 'expire', actors: ['operation_of_law'] })),
    ).toEqual([]))

  it('still refuses operation of law without a spec on another purpose', () =>
    expect(
      issuesOf(onTransition('abandon', { purpose: 'withdraw', actors: ['operation_of_law'] })),
    ).toContain(`${L} transition abandon names operation_of_law without operationOfLaw`))

  it('accepts a lifecycleBy that covers every choice', () =>
    expect(issuesOf(xxChoiceManifest())).toEqual([]))

  it('refuses lifecycleKey with lifecycleBy', () =>
    expect(issuesOf(xxChoiceManifest({ lifecycleKey: 'xx.review_process' }))).toContain(
      'classification xx.site_review: names both lifecycleKey and lifecycleBy',
    ))

  it('refuses a lifecycleBy on a numeric town fact', () =>
    expect(
      issuesOf(
        xxChoiceManifest({ lifecycleBy: { ...XX_BY_PROCEDURE, townFact: 'xx.households' } }),
      ),
    ).toContain(
      'classification xx.site_review: lifecycleBy names town fact xx.households, which is not categorical',
    ))

  it('refuses a lifecycleBy that misses a choice', () =>
    expect(
      issuesOf(
        xxChoiceManifest({
          lifecycleBy: { ...XX_BY_PROCEDURE, lifecycles: { county: 'xx.review_process' } },
        }),
      ),
    ).toContain('classification xx.site_review: lifecycleBy does not cover choice city'))

  it('refuses a lifecycleBy choice naming an undeclared lifecycle', () =>
    expect(
      issuesOf(
        xxChoiceManifest({
          lifecycleBy: {
            ...XX_BY_PROCEDURE,
            lifecycles: { county: 'xx.review_process', city: 'xx.nowhere' },
          },
        }),
      ),
    ).toContain(
      'classification xx.site_review: lifecycleBy choice city names lifecycle xx.nowhere, which is not declared',
    ))

  it('accepts a setting scoped to the application type', () => {
    const rule = XX_SR_RULES.find((r) => r.key === XX_SR_DECISION_KEY)
    const parsed = ClockRuleSchema.safeParse({
      ...rule,
      length: { unit: 'days', fromSetting: 'xx.bp.days', scope: 'application_type' },
    })
    expect(parsed.success && parsed.data.length).toEqual({
      unit: 'days',
      fromSetting: 'xx.bp.days',
      scope: 'application_type',
    })
  })

  it('accepts a decision date only on a certified review request', () => {
    expect(requestPayload({ status: 'certified', decided_on: '2027-07-25' }).success).toBe(true)
    expect(requestPayload({ status: 'pending', decided_on: '2027-07-25' }).success).toBe(false)
  })

  it('bumps every pack to 0.15.0', () =>
    expect(
      [packById('nh'), packById('me'), packById('ky'), XX_PACK].map((p) => p.manifest.version),
    ).toEqual(['0.15.0', '0.15.0', '0.15.0', '0.15.0']))

  it('keeps the xx lifecycle fixture valid', () =>
    expect(issuesOf(XX_LIFECYCLE.manifest)).toEqual([]))
})
