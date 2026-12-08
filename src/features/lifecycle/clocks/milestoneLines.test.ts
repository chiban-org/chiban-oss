import { describe, expect, it } from 'vitest'
import { milestoneLines } from '@/features/lifecycle/clocks/milestoneLines'

describe('milestoneLines', () => {
  it('parses well-formed lines in order', () =>
    expect(
      milestoneLines('phase_one | Phase one | 2027-06-01\nphase_two | Phase two | 2028-06-01\n'),
    ).toEqual({
      ok: true,
      value: [
        { key: 'phase_one', label: 'Phase one', dueOn: '2027-06-01' },
        { key: 'phase_two', label: 'Phase two', dueOn: '2028-06-01' },
      ],
    }))
  it('refuses a repeated key', () =>
    expect(
      milestoneLines('phase_one | Phase one | 2027-06-01\nphase_one | Again | 2028-06-01'),
    ).toEqual({ ok: false, error: 'duplicate_key' }))
  it('refuses a line with two fields', () =>
    expect(milestoneLines('phase_one | 2027-06-01')).toEqual({
      ok: false,
      error: 'line_malformed',
    }))
  it('refuses a date that is not a civil date', () =>
    expect(milestoneLines('phase_one | Phase one | 2027-02-30')).toEqual({
      ok: false,
      error: 'line_malformed',
    }))
})
