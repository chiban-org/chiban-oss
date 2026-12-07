import { describe, expect, it } from 'vitest'
import type { ApplicationStatus } from '@/features/lifecycle/caseStatus'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { applicationChipStatus as chipOf } from './chipStatus'

const applicationChipStatus = (category: StateCategory, entered: MovePurpose | null = null) =>
  chipOf({
    label: category,
    portalLabel: category,
    category,
    terminal: category.startsWith('closed'),
    entered,
  } satisfies ApplicationStatus)

describe('applicationChipStatus', () => {
  it('maps outcome categories to their status colors and everything else to neutral', () => {
    expect(applicationChipStatus('active')).toBe('passed')
    expect(applicationChipStatus('closed_denied')).toBe('failed')
    expect(applicationChipStatus('open')).toBe('neutral')
    expect(applicationChipStatus('closed_other')).toBe('neutral')
  })

  it('shows a suspended permit as overdue and an expired one as failed, as before lifecycles', () => {
    expect(applicationChipStatus('active', 'suspend')).toBe('overdue')
    expect(applicationChipStatus('closed_other', 'expire')).toBe('failed')
    expect(applicationChipStatus('closed_other', 'withdraw')).toBe('neutral')
  })
})
