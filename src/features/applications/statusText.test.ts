import { describe, expect, it } from 'vitest'
import { applicationStatusText as textOf } from '@/features/applications/statusText'
import type { ApplicationStatus } from '@/features/lifecycle/caseStatus'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { partyLine, partyRoleLabel } from '@/features/projects/partyRoleLabels'
import { reviewStatusLabel } from '@/features/reviews/statusLabels'

const statusIn = (label: string, category: StateCategory): ApplicationStatus => ({
  label,
  portalLabel: label,
  category,
  terminal: category.startsWith('closed'),
  entered: null,
  suspended: false,
})

const applicationStatusText = (
  at: [string, StateCategory],
  substep: string | null,
  declared: { key: string; label: string }[],
  board?: boolean,
) => textOf(statusIn(...at), substep, declared, board)

const declared = [{ key: 'co_pending', label: 'Certificate of occupancy pending' }]

describe('applicationStatusText', () => {
  it('uses the declared substep label in lower case after the state label', () => {
    expect(applicationStatusText(['Issued', 'active'], 'co_pending', declared)).toBe(
      'Issued, certificate of occupancy pending',
    )
  })

  it('falls back to readable words for an undeclared substep', () => {
    expect(applicationStatusText(['Under review', 'open'], 'plan_review', [])).toBe(
      'Under review, plan review',
    )
  })

  it('shows only the state when there is no substep', () => {
    expect(applicationStatusText(['Submitted', 'intake'], null, declared)).toBe('Submitted')
  })

  it('reads Approved for a decided category when there is no board, whatever the lifecycle calls it', () => {
    expect(applicationStatusText(['Permit granted', 'decided'], null, [], false)).toBe('Approved')
    expect(applicationStatusText(['Permit granted', 'decided'], null, [], true)).toBe(
      'Permit granted',
    )
  })
})

describe('reviewStatusLabel', () => {
  it('labels every review status', () => {
    expect(reviewStatusLabel('pending')).toBe('Pending')
    expect(reviewStatusLabel('commented')).toBe('Commented')
    expect(reviewStatusLabel('signed_off')).toBe('Signed off')
  })
})

describe('party role labels', () => {
  it('labels each role', () => {
    expect(partyRoleLabel('applicant')).toBe('Applicant')
    expect(partyRoleLabel('owner')).toBe('Owner')
  })

  it('shows a name that repeats the role once', () => {
    expect(partyLine('Applicant', 'applicant')).toBe('Applicant')
    expect(partyLine('Pat Smith', 'owner')).toBe('Pat Smith, Owner')
  })
})
