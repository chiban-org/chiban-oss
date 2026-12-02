import { describe, expect, it } from 'vitest'
import {
  citationClocks,
  citationTexts,
  civilOffenseConfirmation,
  offerCovers,
  offeredServiceMethods,
  offersOpenUnder,
  packCitationRule,
  responseLength,
} from '@/features/citations/citationRule'
import { loadPack } from '@/features/packs/loadPack'
import { withPackForTest } from '@/features/packs/registry'
import type { CitationRule } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CITATION, XX_CITATION_OPTIONS_ON } from '@/test/packs/xx/citation'

const decl = XX_CITATION.manifest.localOptions

function rule(): CitationRule {
  const found = packCitationRule()
  if (found === null) throw new Error('no citation rule')
  return found
}

describe('the citation rule readers', () => {
  it('opens offers only when every condition holds', () =>
    withPackForTest(XX_CITATION, () => {
      expect(offersOpenUnder(rule(), {}, decl).map((o) => o.key)).toEqual([])
      expect(offersOpenUnder(rule(), { 'xx.code_board': true }, decl).map((o) => o.key)).toEqual([
        'ordinance',
      ])
      expect(offersOpenUnder(rule(), XX_CITATION_OPTIONS_ON, decl).map((o) => o.key)).toEqual([
        'ordinance',
        'zoning',
      ])
    }))

  it('counts the response in business days only when the town says so', () =>
    withPackForTest(XX_CITATION, () => {
      const { response } = citationClocks(loadPack(), rule())
      expect(responseLength(rule(), response, {}, decl)).toEqual({ unit: 'days', value: 7 })
      expect(responseLength(rule(), response, { 'xx.citation_business_days': true }, decl)).toEqual(
        { unit: 'business_days', value: 7 },
      )
    }))

  it('resolves the three clocks of the rule', () =>
    withPackForTest(XX_CITATION, () => {
      const clocks = citationClocks(loadPack(), rule())
      expect([clocks.response.key, clocks.hearingNotice.key, clocks.appeal.key]).toEqual([
        'xx.enf.citation_response',
        'xx.enf.citation_hearing_notice',
        'xx.enf.citation_appeal',
      ])
    }))

  it('reads coverage, service methods, texts and the civil offense confirmation', () =>
    withPackForTest(XX_CITATION, () => {
      const [ordinance] = rule().offers
      if (ordinance === undefined) throw new Error('no offer')
      expect(offerCovers(ordinance, 'other_local_ordinance')).toBe(true)
      expect(offerCovers(ordinance, 'building_code')).toBe(false)
      expect(offeredServiceMethods(rule())).toEqual([
        'personal',
        'adult_on_premises',
        'first_class_mail',
        'posting',
      ])
      expect(citationTexts(rule()).waiver).toBe(
        'Not paying or contesting in time waives the hearing and the appeal.',
      )
      expect(civilOffenseConfirmation(rule())).toBe(
        'The town has confirmed that this ordinance section says each violation is a civil offense (Vellmora Code Board Act 2).',
      )
    }))

  it('finds no citation rule in the base xx pack', () => {
    withPackForTest(XX_PACK, () => expect(packCitationRule()).toBeNull())
  })
})
