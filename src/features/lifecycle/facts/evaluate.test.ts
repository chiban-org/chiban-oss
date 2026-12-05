import { describe, expect, it } from 'vitest'
import { FactConditionSchema, flattenConditions } from '@/features/packs/schema/factConditions'
import type { CivilDate } from '@/types/civilDate'
import { evaluateCondition, factContextOf } from './evaluate'
import type { FactContext } from './types'

const d = (s: string) => s as CivilDate
const base = factContextOf({ classification: 'residential', dwellingUnits: 3, afterTheFact: false })
const ctx: FactContext = {
  ...base,
  events: [
    { key: 'xx.review_opened', seq: 4, effectiveOn: d('2027-01-10') },
    { key: 'decided', seq: 7, effectiveOn: d('2027-02-10') },
  ],
  clocks: [
    { ruleKey: 'xx.sr.decision', status: 'met', currentDue: d('2027-02-15') },
    { ruleKey: 'xx.sr.decision', status: 'running', currentDue: d('2027-03-31') },
    { ruleKey: 'xx.sr.court_window', status: 'running', currentDue: d('2027-03-16') },
  ],
  switches: { 'xx.silence_grants': true },
  today: d('2027-03-20'),
  moveOn: d('2027-01-15'),
}

describe('fact evaluator', () => {
  it('reads events', () => {
    expect(
      evaluateCondition(ctx, { fact: 'event', event: 'xx.review_opened', occurred: true }),
    ).toBe(true)
    expect(evaluateCondition(ctx, { fact: 'event', event: 'issued', occurred: false })).toBe(true)
  })

  it('reads the latest clock of a rule', () => {
    expect(
      evaluateCondition(ctx, { fact: 'clock', clock: 'xx.sr.decision', status: 'running' }),
    ).toBe(true)
    expect(evaluateCondition(ctx, { fact: 'clock', clock: 'xx.sr.decision', status: 'met' })).toBe(
      false,
    )
    expect(
      evaluateCondition(ctx, { fact: 'clock', clock: 'xx.sr.court_window', status: 'elapsed' }),
    ).toBe(true)
    expect(
      evaluateCondition(ctx, { fact: 'clock', clock: 'xx.sr.record_grant', status: 'running' }),
    ).toBe(false)
  })

  it('reads event timing against the move', () => {
    const at = (daysBeforeTransition: number) =>
      evaluateCondition(ctx, {
        fact: 'eventDate',
        event: 'xx.review_opened',
        onOrBefore: { daysBeforeTransition },
      })
    expect(at(5)).toBe(true)
    expect(at(6)).toBe(false)
  })

  it('reads switches, absent as off', () => {
    expect(evaluateCondition(ctx, { fact: 'switch', key: 'xx.silence_grants', is: true })).toBe(
      true,
    )
    expect(
      evaluateCondition(ctx, { fact: 'switch', key: 'xx.extensions_allowed', is: false }),
    ).toBe(true)
  })

  it('counts at least n of', () => {
    const of = [
      { fact: 'event', event: 'decided', occurred: true },
      { fact: 'event', event: 'issued', occurred: true },
      { fact: 'dwellingUnits', gt: 2 },
    ] as const
    expect(evaluateCondition(ctx, { fact: 'atLeast', n: 2, of: [...of] })).toBe(true)
    expect(evaluateCondition(ctx, { fact: 'atLeast', n: 3, of: [...of] })).toBe(false)
  })

  it('answers legacy facts as factMatches did', () => {
    expect(evaluateCondition(ctx, { fact: 'classification', in: ['residential'] })).toBe(true)
    expect(
      evaluateCondition(ctx, [
        { fact: 'dwellingUnits', gt: 2 },
        { fact: 'dwellingUnits', gt: 3 },
      ]),
    ).toBe(false)
  })

  it('refuses an atLeast that asks for more than it lists', () =>
    expect(
      FactConditionSchema.safeParse({
        fact: 'atLeast',
        n: 2,
        of: [{ fact: 'dwellingUnits', gt: 0 }],
      }).success,
    ).toBe(false))

  it('flattens atLeast for key scans', () =>
    expect(
      flattenConditions({
        fact: 'atLeast',
        n: 1,
        of: [{ fact: 'determination', key: 'xx.wetland_buffer', is: true }],
      }).map((c) => c.fact),
    ).toEqual(['atLeast', 'determination']))
})
