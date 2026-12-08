import { describe, expect, it } from 'vitest'
import { enforcementCaseLifecycle } from '@/features/enforcement/caseLifecycle'
import { caseChipStatus } from './chipStatus'

function chipAt(state: string) {
  const lifecycle = enforcementCaseLifecycle()
  const found = lifecycle.states.find((s) => s.key === state)
  if (found === undefined) throw new TypeError(`no state ${state}`)
  return caseChipStatus({
    state,
    stateCategory: found.category,
    lifecycleKey: lifecycle.key,
    lifecycleVersion: lifecycle.version,
  })
}

describe('caseChipStatus', () => {
  it('marks a found violation as failed and a resolved case as passed', () => {
    expect(chipAt('violation_found')).toBe('failed')
    expect(chipAt('resolved')).toBe('passed')
    expect(chipAt('no_violation')).toBe('passed')
  })

  it('marks open legal steps as needing attention', () => {
    expect(chipAt('order_issued')).toBe('overdue')
    expect(chipAt('in_court')).toBe('overdue')
  })

  it('keeps intake, investigating and closed cases neutral', () => {
    expect(chipAt('intake')).toBe('neutral')
    expect(chipAt('investigating')).toBe('neutral')
    expect(chipAt('closed')).toBe('neutral')
  })
})
