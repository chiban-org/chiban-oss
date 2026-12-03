import { describe, expect, it } from 'vitest'
import { classificationOpen } from '@/features/localOptions/evaluate'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { packById, withPackForTest } from '@/features/packs/registry'
import { PackManifestSchema } from '@/features/packs/schema'
import { packVocabulary } from '@/features/packs/vocabulary'
import { mergeFieldLabelsFor } from '@/features/templates/mergeFieldWords'
import { KY_PACK } from './index'
import { KY_LOCAL_OPTIONS } from './localOptions'
import { KY_PACK_MANIFEST } from './manifest'
import { KY_RULE_AREAS } from './ruleAreas'
import { KY_STATUTE_IDS, krs } from './urls'

function clockOf(key: string) {
  const rule = KY_PACK_MANIFEST.rules.find((r) => r.key === key)
  if (rule === undefined || rule.kind !== 'clock') throw new Error(`no clock ${key}`)
  return rule
}

describe('ky pack', () => {
  it('validates and loads through the registry', () => {
    expect(PackManifestSchema.safeParse(KY_PACK_MANIFEST).error?.issues ?? []).toEqual([])
    expect(packById('ky')).toBe(KY_PACK)
    withPackForTest(KY_PACK, () => {
      expect(loadPack().id).toBe('ky')
      expect(loadPack().version).toBe('0.11.0')
    })
  })

  it('cites a Kentucky https url on every rule except town rules', () => {
    for (const rule of KY_PACK_MANIFEST.rules) {
      if (rule.citation.url === null) {
        expect(rule.citation).toEqual({ label: 'Town rule', url: null })
        continue
      }
      const url = new URL(rule.citation.url)
      expect(url.protocol).toBe('https:')
      expect(url.host).toBe('apps.legislature.ky.gov')
    }
  })

  it('labels every town setting cited as a town rule as a Chiban starting value', () => {
    const townRuleSettings = KY_PACK_MANIFEST.rules.filter(
      (r) => r.kind === 'town_setting' && r.citation.url === null,
    )
    for (const s of townRuleSettings) {
      expect(s.citation).toEqual({ label: 'Town rule', url: null })
      expect(s.label.endsWith('(Chiban starting value)')).toBe(true)
    }
  })

  it('puts every rule in exactly one rule area', () => {
    const placed = KY_RULE_AREAS.flatMap((area) => area.rules.map((r) => r.key))
    expect(new Set(placed).size).toBe(placed.length)
    expect([...placed].sort()).toEqual(KY_PACK_MANIFEST.rules.map((r) => r.key).sort())
    expect(KY_RULE_AREAS.map((a) => a.title)).toEqual([
      'Building permits',
      'Electrical permits',
      'Planning Commission and map amendments',
      'Plats',
      'Board of Adjustment',
      'Appeals',
      'Enforcement and citations',
      'Follow-ups (restriction certificates, map updates, annual review)',
      'Open Records requests',
    ])
  })

  it('publishes the appeal hearing notice 7 days before, within KRS 424.130(1)(d)', () => {
    const lead = clockOf('ky.boa.appeal_publication_lead')
    expect(lead.length).toEqual({ unit: 'days', value: 7 })
    expect(lead.direction).toBe('before')
  })

  it('refuses publication proof earlier than 21 days before the hearing', () => {
    for (const key of ['ky.boa.appeal_publication', 'ky.boa.hearing_publication']) {
      const rule = KY_PACK_MANIFEST.rules.find((r) => r.key === key)
      if (rule === undefined || rule.kind !== 'notice_requirement') throw new Error(key)
      expect(rule.earliestBefore).toEqual({ unit: 'days', value: 21 })
      expect(clockOf(rule.leadRuleKey).citation.label).toBe('KRS 424.130(1)(d)')
    }
  })

  it('cites KRS 100.263 on the appeal hearing notice and KRS 424.130(1)(d) on the variance and conditional use hearing notice', () => {
    const citationOf = (key: string) =>
      KY_PACK_MANIFEST.rules.find((r) => r.key === key)?.citation.label
    const boundTo = (key: string) =>
      KY_PACK_MANIFEST.classifications
        .filter((c) => c.noticeRequirementKeys.includes(key))
        .map((c) => c.key)
    expect(citationOf('ky.boa.appeal_publication')).toBe('KRS 100.263')
    expect(boundTo('ky.boa.appeal_publication')).toEqual(['ky.boa_admin_appeal'])
    expect(citationOf('ky.boa.hearing_publication')).toBe('KRS 424.130(1)(d)')
    expect(boundTo('ky.boa.hearing_publication')).toEqual([
      'ky.boa_variance',
      'ky.boa_conditional_use',
    ])
  })

  it('answers a records request within 5 business days (KRS 61.880(1))', () => {
    expect(clockOf('ky.records.response').length).toEqual({ unit: 'business_days', value: 5 })
  })

  it('finds its rules by key', () => {
    withPackForTest(KY_PACK, () => {
      expect(ruleByKey(loadPack(), 'ky.records.delay').key).toBe('ky.records.delay')
    })
  })

  it('gates single-family permits behind the ordinance option, off by default', () => {
    expect(classificationOpen('ky.bp_single_family', {}, KY_LOCAL_OPTIONS)).toBe(false)
    expect(classificationOpen('ky.bp_commercial', {}, KY_LOCAL_OPTIONS)).toBe(true)
  })

  it('names the planning commission chair in the template editor', () => {
    expect(
      withPackForTest(
        KY_PACK,
        () => mergeFieldLabelsFor(packVocabulary())['signer.planning_board_chair.title'],
      ),
    ).toBe('Planning Commission chair title')
  })

  it("declares one board type per unique function and Maine's advisory set", () => {
    expect(KY_PACK_MANIFEST.boardTypes.map((b) => [b.key, b.function])).toEqual([
      ['planning_commission', 'planning'],
      ['board_of_adjustment', 'appeals'],
      ['legislative_body', 'legislative'],
      ['code_enforcement_board', 'enforcement'],
      ['historic_district_commission', 'advisory'],
      ['building_code_board_of_appeals', 'advisory'],
      ['conservation_commission', 'advisory'],
      ['heritage_commission', 'advisory'],
      ['agricultural_commission', 'advisory'],
      ['housing_commission', 'advisory'],
      ['other', 'advisory'],
    ])
    for (const fn of ['planning', 'appeals', 'legislative', 'enforcement'])
      expect(KY_PACK_MANIFEST.boardTypes.filter((b) => b.function === fn)).toHaveLength(1)
    expect(
      KY_PACK_MANIFEST.boardTypes
        .filter((b) => b.function !== 'advisory')
        .map((b) => [b.label, b.shortLabel, b.abbreviation]),
    ).toEqual([
      ['Planning Commission', 'Planning Commission', 'PC'],
      ['Board of Adjustment', 'Board of Adjustment', 'BOA'],
      ['City Council', 'City Council', 'Council'],
      ['Code Enforcement Board', 'Code Enforcement Board', 'CEB'],
    ])
  })

  it('names the legislative body City Council by default', () => {
    const body = KY_PACK_MANIFEST.boardTypes.find((b) => b.key === 'legislative_body')
    expect(body?.defaultShortName).toBe('City Council')
    expect(body?.description).toContain('Fiscal Court')
  })

  it('measures in EPSG 3089', () => {
    expect(KY_PACK.spatial).toEqual({
      projectedSrid: 3089,
      label: 'NAD83 / Kentucky Single Zone (ftUS)',
    })
  })

  it('offers one free-text PVA parcel number format', () => {
    expect(KY_PACK.parcelIdFormats).toEqual([
      {
        key: 'pva_map',
        label: 'PVA parcel number',
        kind: 'free_text',
        width: null,
        isDisplay: true,
        example: '012-00-00-034.00',
      },
    ])
  })

  it('resolves by id with docs slug kentucky', () => {
    expect(packById('ky').docsSlug).toBe('kentucky')
  })

  it('carries the Kentucky labels', () => {
    expect(KY_PACK.labels).toEqual({
      stateLicenseNumber: 'Kentucky license number',
      recordsLaw: 'Open Records Act',
      recordsRequest: {
        singular: 'Open Records request',
        plural: 'Open Records requests',
        article: 'an',
      },
      governingBody: 'legislative body',
      rehearing: { noun: 'rehearing', capitalised: 'Rehearing', article: 'a' },
      significantDecisionQuestion: null,
      significantDecisionHelp: null,
      administrativeOfficials: ['administrative official'],
      recordsRequestPrefix: 'ORR',
      timeStatementDateLabel: 'Earliest date the records will be available',
      citations: {
        exerciseFloorAuthority: 'city or county ordinance',
        abutterListIssued: { label: 'KRS 100.212(2)', url: krs(KY_STATUTE_IDS.krs100212) },
      },
      localOptions: {
        title: 'Kentucky local choices',
        description:
          'Which optional Kentucky programs the city or county has adopted by ordinance.',
      },
    })
    expect(krs(KY_STATUTE_IDS.krs100212)).toBe(
      'https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=26728',
    )
  })
})
