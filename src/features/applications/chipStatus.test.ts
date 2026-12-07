import { NH_BUILDING_PERMIT_KEY } from '@packs/nh/lifecycles/permit'
import { describe, expect, it } from 'vitest'
import { type ApplicationStatus, applicationStatusOf } from '@/features/lifecycle/caseStatus'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { applicationChipStatus as chipOf } from './chipStatus'

const applicationChipStatus = (
  category: StateCategory,
  entered: MovePurpose | null = null,
  suspended = false,
) =>
  chipOf({
    label: category,
    portalLabel: category,
    category,
    terminal: category.startsWith('closed'),
    entered,
    suspended,
  } satisfies ApplicationStatus)

describe('applicationChipStatus', () => {
  it('maps outcome categories to their status colors and everything else to neutral', () => {
    expect(applicationChipStatus('active')).toBe('passed')
    expect(applicationChipStatus('closed_denied')).toBe('failed')
    expect(applicationChipStatus('open')).toBe('neutral')
    expect(applicationChipStatus('closed_other')).toBe('neutral')
  })

  it('shows a suspended permit as overdue and an expired one as failed, as before lifecycles', () => {
    expect(applicationChipStatus('active', null, true)).toBe('overdue')
    expect(applicationChipStatus('closed_other', 'expire')).toBe('failed')
    expect(applicationChipStatus('closed_other', 'withdraw')).toBe('neutral')
  })

  it('reads a pinned suspended permit as overdue and a pinned expired one as failed', () => {
    const pinned = {
      lifecycleKey: NH_BUILDING_PERMIT_KEY,
      lifecycleVersion: 1,
      recordedEntry: null,
      suspended: false,
    }
    const suspended = applicationStatusOf({
      state: 'issued',
      stateCategory: 'active',
      ...pinned,
      suspended: true,
    })
    const expired = applicationStatusOf({
      state: 'expired',
      stateCategory: 'closed_other',
      ...pinned,
    })
    const withdrawn = applicationStatusOf({
      state: 'withdrawn',
      stateCategory: 'closed_other',
      ...pinned,
    })
    expect([chipOf(suspended), chipOf(expired), chipOf(withdrawn)]).toEqual([
      'overdue',
      'failed',
      'neutral',
    ])
  })
})
