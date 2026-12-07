import { describe, expect, it } from 'vitest'
import { currentTakeStep, takeStepLinks } from '@/features/counter/intake/intakeSteps'

const base = {
  payTiming: 'at_intake' as const,
  dueCents: 0,
  requested: undefined,
  enteredBy: null,
  filed: true,
}

describe('currentTakeStep', () => {
  it('opens a draft on the form unless another draft step is asked for', () => {
    expect(currentTakeStep({ ...base, state: 'draft', stateCategory: 'intake' })).toBe('form')
    expect(
      currentTakeStep({ ...base, state: 'draft', stateCategory: 'intake', requested: 'documents' }),
    ).toBe('documents')
    expect(
      currentTakeStep({ ...base, state: 'draft', stateCategory: 'intake', requested: 'done' }),
    ).toBe('form')
  })

  it('asks for the fee after submitting when an intake fee is still due', () => {
    expect(
      currentTakeStep({ ...base, state: 'submitted', stateCategory: 'intake', dueCents: 15000 }),
    ).toBe('fee')
  })

  it('lets the clerk finish without taking the fee', () => {
    expect(
      currentTakeStep({
        ...base,
        state: 'submitted',
        stateCategory: 'intake',
        dueCents: 15000,
        requested: 'done',
      }),
    ).toBe('done')
  })

  it('skips the fee for a type paid at approval', () => {
    expect(
      currentTakeStep({
        ...base,
        payTiming: 'at_approval',
        state: 'submitted',
        stateCategory: 'intake',
        dueCents: 500,
      }),
    ).toBe('done')
  })

  it('says a withdrawn application was withdrawn', () => {
    expect(
      currentTakeStep({
        ...base,
        state: 'withdrawn',
        stateCategory: 'closed_other',
        enteredBy: 'withdraw',
      }),
    ).toBe('withdrawn')
  })

  it('says a draft discarded before filing was withdrawn', () => {
    expect(
      currentTakeStep({ ...base, state: 'withdrawn', stateCategory: 'closed_other', filed: false }),
    ).toBe('withdrawn')
  })

  it('gives an expired permit the record navigation, not the withdrawal screen', () => {
    expect(
      currentTakeStep({
        ...base,
        state: 'expired',
        stateCategory: 'closed_other',
        enteredBy: 'expire',
      }),
    ).toBe('done')
  })
})

describe('takeStepLinks', () => {
  it('lists the fee step only for a type paid at intake', () => {
    expect(takeStepLinks('at_intake').map((s) => s.key)).toContain('fee')
    expect(takeStepLinks('at_approval').map((s) => s.key)).not.toContain('fee')
  })
})
