import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import type { EnforcementStatus } from '@/db/schema'
import { withPackForTest } from '@/features/packs/registry'
import {
  type Lifecycle,
  type PackManifest,
  PackManifestSchema,
  type StatePack,
} from '@/features/packs/schema'
import { categoryOfState } from '@/test/caseStates'
import { type CaseStageInput, caseStages } from './stageStrip'

function strip(status: EnforcementStatus, o: Partial<CaseStageInput> = {}): string {
  return caseStages({
    state: status,
    category: categoryOfState('enforcement_case', status),
    stayed: false,
    violationFound: true,
    orderIssued: true,
    inCourt: true,
    overdue: false,
    ...o,
  })
    .map(
      (s) =>
        `${s.label}${s.status === 'done' ? ' ✓' : s.status === 'current' ? ' ●' : ''}${s.overdue ? ' !' : ''}`,
    )
    .join(' | ')
}

const AHEAD = { violationFound: false, orderIssued: false, inCourt: false }

function renamed(key: string): string {
  return key === 'investigating' ? 'field_review' : key
}

function renamedTarget(to: Lifecycle['transitions'][number]['to']) {
  if (to === undefined) return undefined
  if (typeof to === 'string') return renamed(to)
  return Object.fromEntries(
    Object.entries(to).map(([outcome, key]) => [outcome, key === null ? null : renamed(key)]),
  )
}

function withFieldReview(l: Lifecycle): Lifecycle {
  return {
    ...l,
    states: l.states.map((s) =>
      s.key === 'investigating' ? { ...s, key: 'field_review', label: 'Field review' } : s,
    ),
    transitions: l.transitions.map((t) => ({
      ...t,
      from: typeof t.from === 'string' ? renamed(t.from) : t.from.map(renamed),
      to: renamedTarget(t.to),
    })),
  }
}

function fieldReviewManifest(manifest: PackManifest): PackManifest {
  return {
    ...manifest,
    lifecycles: (manifest.lifecycles ?? []).map((l) =>
      l.caseKind === 'enforcement_case' ? withFieldReview(l) : l,
    ),
  }
}

const FIELD_REVIEW: StatePack = { ...NH_PACK, manifest: fieldReviewManifest(NH_PACK.manifest) }

describe('the case stage strip', () => {
  it.each([
    [
      'intake',
      AHEAD,
      'Received ● | Under investigation | Violation found | Order issued | In court | Resolved | Closed',
    ],
    [
      'investigating',
      AHEAD,
      'Received ✓ | Under investigation ● | Violation found | Order issued | In court | Resolved | Closed',
    ],
    [
      'violation_found',
      { orderIssued: false, inCourt: false },
      'Received ✓ | Under investigation ✓ | Violation found ● | Order issued | In court | Resolved | Closed',
    ],
    [
      'order_issued',
      { inCourt: false },
      'Received ✓ | Under investigation ✓ | Violation found ✓ | Order issued ● | In court | Resolved | Closed',
    ],
    [
      'in_court',
      {},
      'Received ✓ | Under investigation ✓ | Violation found ✓ | Order issued ✓ | In court ● | Resolved | Closed',
    ],
    [
      'resolved',
      {},
      'Received ✓ | Under investigation ✓ | Violation found ✓ | Order issued ✓ | In court ✓ | Resolved ● | Closed',
    ],
    [
      'closed',
      {},
      'Received ✓ | Under investigation ✓ | Violation found ✓ | Order issued ✓ | In court ✓ | Resolved ✓ | Closed ✓',
    ],
  ] as const)('marks the stages at %s', (status, o, expected) => {
    expect(strip(status, o)).toBe(expected)
  })

  it('drops the order and court stages a resolved case skipped', () => {
    expect(strip('resolved', { orderIssued: false, inCourt: false })).toBe(
      'Received ✓ | Under investigation ✓ | Violation found ✓ | Resolved ● | Closed',
    )
  })

  it('inserts Stayed as the current stage after the stage reached', () => {
    expect(strip('order_issued', { stayed: true, inCourt: false })).toBe(
      'Received ✓ | Under investigation ✓ | Violation found ✓ | Order issued ✓ | Stayed ● | In court | Resolved | Closed',
    )
  })

  it('ends at No violation found in place of the stages not reached', () => {
    expect(strip('no_violation', AHEAD)).toBe(
      'Received ✓ | Under investigation ✓ | No violation found ●',
    )
  })

  it('closes after no violation with every stage done', () => {
    expect(strip('closed', AHEAD)).toBe(
      'Received ✓ | Under investigation ✓ | No violation found ✓ | Closed ✓',
    )
  })

  it('marks only the current stage overdue', () => {
    expect(strip('order_issued', { inCourt: false, overdue: true })).toBe(
      'Received ✓ | Under investigation ✓ | Violation found ✓ | Order issued ● ! | In court | Resolved | Closed',
    )
  })

  it('names the stage the investigate move enters by the pack label', () => {
    expect(PackManifestSchema.safeParse(FIELD_REVIEW.manifest).success).toBe(true)
    const labels = withPackForTest(FIELD_REVIEW, () =>
      caseStages({
        ...AHEAD,
        state: 'field_review',
        category: 'open',
        stayed: false,
        overdue: false,
      }),
    ).map((s) => s.label)
    expect(labels[1]).toBe('Field review')
  })
})
