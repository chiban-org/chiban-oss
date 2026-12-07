import { describe, expect, it } from 'vitest'
import type { CaseFactContext } from './caseFacts'
import { evaluateCondition, factContextOf } from './evaluate'

const base = factContextOf({ classification: 'residential', dwellingUnits: 1, afterTheFact: false })
const ctx = (patch: Partial<CaseFactContext>): CaseFactContext => ({ ...base, ...patch })

describe('phase 4 fact kinds', () => {
  it('holds a bound rule only when the case binds it', () => {
    expect(evaluateCondition(ctx({ bound: ['xx.r'] }), { fact: 'bound', rule: 'xx.r' })).toBe(true)
    expect(evaluateCondition(ctx({ bound: ['xx.q'] }), { fact: 'bound', rule: 'xx.r' })).toBe(false)
    expect(evaluateCondition(ctx({}), { fact: 'bound', rule: 'xx.r' })).toBe(false)
  })

  it('reads the case category', () => {
    const active = ctx({ category: 'active' })
    expect(evaluateCondition(active, { fact: 'category', in: ['active'] })).toBe(true)
    expect(evaluateCondition(active, { fact: 'category', in: ['decided'] })).toBe(false)
  })

  it('holds a parcel area only when the case is in one of the named areas', () => {
    const etj = ctx({ area: 'xx.etj' })
    expect(evaluateCondition(etj, { fact: 'parcelArea', in: ['xx.etj'] })).toBe(true)
    expect(evaluateCondition(etj, { fact: 'parcelArea', in: ['xx.city'] })).toBe(false)
    expect(evaluateCondition(ctx({}), { fact: 'parcelArea', in: ['xx.city'] })).toBe(false)
  })
})
