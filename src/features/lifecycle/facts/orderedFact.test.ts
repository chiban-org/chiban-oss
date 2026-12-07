import { describe, expect, it } from 'vitest'
import { evaluateCondition, factContextOf } from './evaluate'

const base = factContextOf({ classification: 'residential', dwellingUnits: 1, afterTheFact: false })
const ORDERED = { fact: 'ordered', slot: 'xx.review_order' } as const

describe('the ordered fact', () => {
  it('holds when no constraint applies to the case', () =>
    expect(evaluateCondition(base, ORDERED)).toBe(true))

  it('holds once every review ordered before this one has decided', () =>
    expect(
      evaluateCondition(
        { ...base, ordered: [{ slot: 'xx.review_order', satisfied: true }] },
        ORDERED,
      ),
    ).toBe(true))

  it('does not hold while an earlier review is still open', () =>
    expect(
      evaluateCondition(
        { ...base, ordered: [{ slot: 'xx.review_order', satisfied: false }] },
        ORDERED,
      ),
    ).toBe(false))
})
