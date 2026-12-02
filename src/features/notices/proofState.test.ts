import { describe, expect, it } from 'vitest'
import { proofState } from '@/features/notices/proofState'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate

describe('proofState', () => {
  it('marks proof before the earliest day too early and on the earliest day on time', () => {
    expect(proofState(d('2027-01-28'), d('2027-02-16'), d('2027-01-29'))).toBe('proved_too_early')
    expect(proofState(d('2027-01-29'), d('2027-02-16'), d('2027-01-29'))).toBe('proved_on_time')
    expect(proofState(d('2027-02-17'), d('2027-02-16'), d('2027-01-29'))).toBe('proved_late')
  })

  it('keeps the old states with no earliest bound', () => {
    expect(proofState(d('2026-01-01'), d('2027-02-16'), null)).toBe('proved_on_time')
    expect(proofState(null, d('2027-02-16'), null)).toBe('missing')
  })
})
