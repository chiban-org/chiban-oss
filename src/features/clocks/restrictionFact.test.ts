import { describe, expect, it } from 'vitest'
import { imposesRestriction, restrictionFact } from '@/features/clocks/restrictionFact'
import { factMatches } from '@/features/clocks/ruleEngine'
import { XX_PACK } from '@/test/packs/xx'
import { XX_FOLLOW_UPS, XX_REZONING_KEY } from '@/test/packs/xx/followUps'

const BASE_FACTS = { classification: null, dwellingUnits: null, afterTheFact: false } as const

describe('the restrictionImposed fact', () => {
  it('on_approval imposes on either approval and not on denial', () => {
    expect(imposesRestriction('on_approval', 'approved')).toBe(true)
    expect(imposesRestriction('on_approval', 'approved_with_conditions')).toBe(true)
    expect(imposesRestriction('on_approval', 'denied')).toBe(false)
  })

  it('on_conditions imposes only with conditions', () => {
    expect(imposesRestriction('on_conditions', 'approved')).toBe(false)
    expect(imposesRestriction('on_conditions', 'approved_with_conditions')).toBe(true)
  })

  it('undeclared never imposes', () => {
    expect(imposesRestriction(undefined, 'approved_with_conditions')).toBe(false)
  })

  it('returns no fact for a classification without a restriction declaration', () => {
    expect(restrictionFact(XX_PACK.manifest, 'xx.board_variance', 'approved', undefined)).toEqual(
      {},
    )
  })

  it('returns no fact without an outcome', () => {
    expect(
      restrictionFact(XX_FOLLOW_UPS.manifest, 'xx.board_variance', undefined, undefined),
    ).toEqual({})
  })

  it('returns the fact for a declared classification', () => {
    expect(restrictionFact(XX_FOLLOW_UPS.manifest, XX_REZONING_KEY, 'approved', undefined)).toEqual(
      {
        restrictionImposed: false,
      },
    )
    expect(
      restrictionFact(
        XX_FOLLOW_UPS.manifest,
        XX_REZONING_KEY,
        'approved_with_conditions',
        undefined,
      ),
    ).toEqual({
      restrictionImposed: true,
    })
  })

  it('factMatches reads restrictionImposed', () => {
    expect(
      factMatches(
        { fact: 'restrictionImposed', is: true },
        { ...BASE_FACTS, restrictionImposed: true },
      ),
    ).toBe(true)
    expect(factMatches({ fact: 'restrictionImposed', is: true }, BASE_FACTS)).toBe(false)
  })
})
