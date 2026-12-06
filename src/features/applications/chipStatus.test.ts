import { describe, expect, it } from 'vitest'
import type { ApplicationStatus } from '@/features/lifecycle/caseStatus'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { applicationChipStatus as chipOf } from './chipStatus'

const applicationChipStatus = (category: StateCategory) =>
  chipOf({
    label: category,
    portalLabel: category,
    category,
    terminal: category.startsWith('closed'),
    core: null,
  } satisfies ApplicationStatus)

describe('applicationChipStatus', () => {
  it('maps outcome categories to their status colors and everything else to neutral', () => {
    expect(applicationChipStatus('active')).toBe('passed')
    expect(applicationChipStatus('closed_denied')).toBe('failed')
    expect(applicationChipStatus('open')).toBe('neutral')
    expect(applicationChipStatus('closed_other')).toBe('neutral')
  })
})
