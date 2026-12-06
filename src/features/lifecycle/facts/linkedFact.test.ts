import { describe, expect, it } from 'vitest'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { CivilDate } from '@/types/civilDate'
import { evaluateCondition, factContextOf } from './evaluate'
import type { FactContext, FactLink } from './types'

const OPEN_PETITION: FactCondition = {
  fact: 'linked',
  link: 'court_petition',
  quantifier: 'none',
  match: { open: true, targetsTransition: ['by_law_grant'] },
}

function petition(patch: Partial<FactLink>): FactLink {
  return {
    kind: 'court_petition',
    direction: 'incoming',
    endedOn: null,
    targetTransition: 'by_law_grant',
    otherState: 'filed',
    otherCategory: 'open',
    otherEvents: [],
    ...patch,
  }
}

function ctxWithLinks(links: FactLink[]): FactContext {
  return {
    ...factContextOf({ classification: 'residential', dwellingUnits: 1, afterTheFact: false }),
    links,
  }
}

describe('the linked fact', () => {
  it('passes none on an empty set', () =>
    expect(evaluateCondition(ctxWithLinks([]), OPEN_PETITION)).toBe(true))

  it('fails none with an open link on the target move', () =>
    expect(evaluateCondition(ctxWithLinks([petition({})]), OPEN_PETITION)).toBe(false))

  it('passes none once the link ended', () =>
    expect(
      evaluateCondition(
        ctxWithLinks([petition({ endedOn: '2027-06-20' as CivilDate })]),
        OPEN_PETITION,
      ),
    ).toBe(true))

  it('ignores a link whose target move was superseded', () =>
    expect(
      evaluateCondition(ctxWithLinks([petition({ targetTransition: null })]), OPEN_PETITION),
    ).toBe(true))

  it('fails any and passes all on an empty set', () => {
    expect(evaluateCondition(ctxWithLinks([]), { ...OPEN_PETITION, quantifier: 'any' })).toBe(false)
    expect(evaluateCondition(ctxWithLinks([]), { ...OPEN_PETITION, quantifier: 'all' })).toBe(true)
  })

  it('counts', () =>
    expect(
      evaluateCondition(ctxWithLinks([petition({}), petition({})]), {
        ...OPEN_PETITION,
        quantifier: 'count',
        count: { gte: 2 },
      }),
    ).toBe(true))

  it('reads only incoming links by default and outgoing on request', () => {
    const outgoing = petition({ direction: 'outgoing' })
    const any = (direction?: 'outgoing'): FactCondition => ({
      fact: 'linked',
      link: 'court_petition',
      quantifier: 'any',
      match: direction === undefined ? {} : { direction },
    })
    expect(evaluateCondition(ctxWithLinks([outgoing]), any())).toBe(false)
    expect(evaluateCondition(ctxWithLinks([outgoing]), any('outgoing'))).toBe(true)
  })
})
