import { afterEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import { XX_CONDITION_GATE } from '@/test/packs/xx/conditionGate'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { describeUnmet } from './describeUnmet'
import { evaluateCondition, factContextOf } from './evaluate'
import type { FactClock, FactContext } from './types'

const DEADLINE: FactCondition = { fact: 'clockDeadline', clock: 'xx.sr.decision', passed: false }

function clock(patch: Partial<FactClock> & { due: string }): FactClock {
  const { due, ...rest } = patch
  return { ruleKey: 'xx.sr.decision', status: 'running', currentDue: due as CivilDate, ...rest }
}

function ctxAt(today: string, clocks: FactClock[]): FactContext {
  return {
    ...factContextOf({ classification: 'residential', dwellingUnits: 1, afterTheFact: false }),
    today: today as CivilDate,
    clocks,
  }
}

afterEach(() => setActivePackForTest(null))

describe('the clock facts', () => {
  it('has not passed a deadline on the due date', () =>
    expect(evaluateCondition(ctxAt('2027-03-15', [clock({ due: '2027-03-15' })]), DEADLINE)).toBe(
      true,
    ))

  it('has passed it the day after', () =>
    expect(
      evaluateCondition(
        ctxAt('2027-03-16', [clock({ due: '2027-03-15', status: 'overdue' })]),
        DEADLINE,
      ),
    ).toBe(false))

  it('counts a lapsed clock', () =>
    expect(
      evaluateCondition(
        ctxAt('2027-06-09', [clock({ due: '2027-06-08', status: 'lapsed' })]),
        DEADLINE,
      ),
    ).toBe(false))

  it('ignores a waived clock', () =>
    expect(
      evaluateCondition(
        ctxAt('2027-03-16', [clock({ due: '2027-03-15', status: 'stopped' })]),
        DEADLINE,
      ),
    ).toBe(true))

  it('has not passed a deadline no clock carries', () =>
    expect(evaluateCondition(ctxAt('2027-03-16', []), DEADLINE)).toBe(true))

  it('judges on the move date when one is given', () =>
    expect(
      evaluateCondition(
        {
          ...ctxAt('2027-06-01', [clock({ due: '2027-03-15' })]),
          moveOn: '2027-03-10' as CivilDate,
        },
        DEADLINE,
      ),
    ).toBe(true))

  it('reads whether any clock is open', () => {
    const open = ctxAt('2027-03-01', [clock({ due: '2027-03-15' })])
    expect(evaluateCondition(open, { fact: 'clocksOpen', is: true })).toBe(true)
    expect(evaluateCondition(ctxAt('2027-03-01', []), { fact: 'clocksOpen', is: true })).toBe(false)
  })

  it('describes open clocks', () => {
    setActivePackForTest(XX_LIFECYCLE)
    expect(
      describeUnmet(
        { fact: 'clocksOpen', is: false },
        ctxAt('2027-06-01', [clock({ due: '2027-06-10' })]),
      ),
    ).toBe('Open deadlines remain: Land board decision deadline.')
  })

  it('describes a pending court petition from the link kind text', () => {
    setActivePackForTest(XX_CONDITION_GATE)
    const petition = {
      kind: 'court_petition',
      direction: 'incoming',
      endedOn: null,
      targetTransition: null,
      otherState: 'filed',
      otherCategory: 'open',
      otherEvents: [],
    } as const
    expect(
      describeUnmet(
        { fact: 'linked', link: 'court_petition', quantifier: 'none', match: { open: true } },
        { ...ctxAt('2027-06-01', []), links: [petition] },
      ),
    ).toBe("A court petition is pending. Record the court's ruling first.")
  })
})
