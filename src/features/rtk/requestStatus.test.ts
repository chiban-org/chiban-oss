import { describe, expect, it } from 'vitest'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import {
  requestChipStatus,
  requestRowChipStatus,
  requestStatusLabel,
} from '@/features/rtk/requestStatus'
import type { CivilDate } from '@/types/civilDate'

function row(stateCategory: StateCategory, firstResponseKind: string | null = null) {
  return { stateCategory, firstResponseKind, stateLabel: 'Responded' }
}

const RUNNING = { kind: 'running', dueOn: '2026-11-09' as CivilDate, daysRemaining: 4 }
const OVERDUE = { kind: 'overdue', dueOn: '2026-10-27' as CivilDate, daysOverdue: 7 }

describe('requestChipStatus', () => {
  it('marks an open request past its date as overdue and a responded one as passed', () => {
    expect(requestChipStatus({ ...row('open'), current: OVERDUE })).toBe('overdue')
    expect(requestChipStatus({ ...row('open'), current: RUNNING })).toBe('neutral')
    expect(requestChipStatus({ ...row('decided'), current: null })).toBe('passed')
    expect(requestChipStatus({ ...row('closed_other'), current: null })).toBe('neutral')
  })
})

describe('requestRowChipStatus', () => {
  it('marks a list row past its next date as overdue whatever its state', () => {
    expect(requestRowChipStatus(row('decided'), true)).toBe('overdue')
  })

  it('shows a decided request as passed and anything else as neutral', () => {
    expect(requestRowChipStatus(row('decided'), false)).toBe('passed')
    expect(requestRowChipStatus(row('open'), false)).toBe('neutral')
    expect(requestRowChipStatus(row('closed_other'), false)).toBe('neutral')
  })
})

describe('a request with only an acknowledgement', () => {
  it('shows as acknowledged, not passed, until a substantive response', () => {
    const acknowledged = row('decided', 'acknowledged')
    expect(requestChipStatus({ ...acknowledged, current: null })).toBe('neutral')
    expect(requestStatusLabel(acknowledged)).toBe('Acknowledged')
    expect(requestRowChipStatus(acknowledged, false)).toBe('neutral')
    const answered = row('decided', 'made_available')
    expect(requestChipStatus({ ...answered, current: null })).toBe('passed')
    expect(requestStatusLabel(answered)).toBe('Responded')
  })
})
