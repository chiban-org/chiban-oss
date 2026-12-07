import { describe, expect, it } from 'vitest'
import type { CivilDate } from '@/types/civilDate'
import type { CaseFactContext } from './caseFacts'
import { evaluateCondition, factContextOf } from './evaluate'
import type { SlotFact } from './slotFact'

const base = factContextOf({ classification: 'residential', dwellingUnits: 1, afterTheFact: false })
const day = (s: string) => s as CivilDate

const RECOMMENDS: SlotFact = {
  slot: 'xx.examiner',
  boundBy: 'town',
  boardType: 'hearing_examiner',
  legalEffect: 'recommendation',
  boundOn: day('2027-03-01'),
  endedOn: day('2027-05-01'),
}
const DECIDES: SlotFact = {
  ...RECOMMENDS,
  legalEffect: 'final',
  boundOn: day('2027-05-01'),
  endedOn: null,
}

function on(date: string): CaseFactContext {
  return { ...base, slots: [RECOMMENDS, DECIDES], moveOn: day(date) }
}

describe('the slot fact', () => {
  it('reads the binding in force on the move date', () => {
    const recommendation = {
      fact: 'slot',
      slot: 'xx.examiner',
      legalEffect: 'recommendation',
    } as const
    expect(evaluateCondition(on('2027-04-30'), recommendation)).toBe(true)
    expect(evaluateCondition(on('2027-05-01'), recommendation)).toBe(false)
  })

  it('compares who bound the slot and the board type', () => {
    expect(
      evaluateCondition(on('2027-04-30'), {
        fact: 'slot',
        slot: 'xx.examiner',
        boundBy: 'town',
        boardType: 'hearing_examiner',
      }),
    ).toBe(true)
    expect(
      evaluateCondition(on('2027-04-30'), {
        fact: 'slot',
        slot: 'xx.examiner',
        boundBy: 'party_election',
      }),
    ).toBe(false)
  })

  it('does not hold for a slot with no binding', () =>
    expect(
      evaluateCondition(
        { ...base, moveOn: day('2027-04-30') },
        { fact: 'slot', slot: 'xx.examiner' },
      ),
    ).toBe(false))
})
