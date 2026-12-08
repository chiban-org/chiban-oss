import { describe, expect, it } from 'vitest'
import {
  citationClocks,
  offersOpenUnder,
  packCitationRule,
} from '@/features/citations/citationRule'
import { localOptionIssues } from '@/features/localOptions/checks'
import { loadPack } from '@/features/packs/loadPack'
import { packById, withPackForTest } from '@/features/packs/registry'

function must<T>(value: T | null): T {
  if (value === null) throw new Error('missing')
  return value
}

describe('the Kentucky code enforcement board citation data', () => {
  it('declares the citation rule with its KRS clocks', () =>
    withPackForTest(packById('ky'), () => {
      const rule = must(packCitationRule())
      const { response, hearingNotice, appeal } = citationClocks(loadPack(), rule)
      expect([response.key, response.length, response.citation.label]).toEqual([
        'ky.ceb.response',
        {
          unit: 'days_or_business_days',
          value: 7,
          businessDaysWhen: { option: 'citation_response_business_days', is: true },
        },
        'KRS 65.8825(6)',
      ])
      expect([hearingNotice.direction, hearingNotice.length, hearingNotice.citation.label]).toEqual(
        ['before', { unit: 'days', value: 7 }, 'KRS 65.8828(1)'],
      )
      expect([appeal.length, appeal.citation.label]).toEqual([
        { unit: 'days', value: 30 },
        'KRS 65.8831(1), (3)',
      ])
    }))

  it('never offers building code and offers zoning only with both options', () =>
    withPackForTest(packById('ky'), () => {
      const rule = must(packCitationRule())
      const decl = loadPack().localOptions
      expect(rule.offers.flatMap((o) => o.provisionKinds)).not.toContain('building_code')
      expect(offersOpenUnder(rule, {}, decl)).toEqual([])
      expect(
        offersOpenUnder(rule, { code_enforcement_board: true }, decl).map((o) => o.key),
      ).toEqual(['ordinance'])
      expect(
        offersOpenUnder(rule, { code_enforcement_board: true, ceb_hears_zoning: true }, decl).map(
          (o) => o.key,
        ),
      ).toEqual(['ordinance', 'zoning'])
    }))

  it('refuses the zoning option without the board option', () =>
    withPackForTest(packById('ky'), () => {
      expect(
        localOptionIssues(
          {
            key: 'default',
            values: { code_enforcement_board: false, ceb_hears_zoning: true },
            facts: {},
          },
          loadPack().localOptions,
        ),
      ).toContainEqual({
        path: 'values.ceb_hears_zoning',
        message: 'turn on "The town has a code enforcement board" first',
      })
    }))

  it('states the zoning question without settling it', () =>
    withPackForTest(packById('ky'), () => {
      const help =
        loadPack().localOptions.options.find((o) => o.key === 'ceb_hears_zoning')?.help ?? ''
      for (const part of [
        'KRS 65.8808(3)',
        'KRS 100.991(1)',
        'No court has decided',
        'Hengehold v. City of Florence',
        'KRS 431.015',
      ])
        expect(help).toContain(part)
    }))

  it('keeps town office closures off the District Court appeal window only', () =>
    withPackForTest(packById('ky'), () => {
      const { response, hearingNotice, appeal } = citationClocks(
        loadPack(),
        must(packCitationRule()),
      )
      expect([response.closureRelief, hearingNotice.closureRelief, appeal.closureRelief]).toEqual([
        undefined,
        undefined,
        false,
      ])
    }))
})
