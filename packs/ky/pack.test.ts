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

  it('cites a legislature.ky.gov or kdla.ky.gov https url on every rule', () => {
    for (const rule of KY_PACK_MANIFEST.rules) {
      const url = new URL(rule.citation.url ?? '')
      expect(['apps.legislature.ky.gov', 'kdla.ky.gov']).toContain(url.host)
    }
  })

  it('publishes the appeal hearing notice 7 days before, within KRS 424.130(1)(d)', () => {
    const lead = clockOf('ky.boa.appeal_publication_lead')
    expect(lead.length).toEqual({ unit: 'days', value: 7 })
    expect(lead.direction).toBe('before')
  })

  it('refuses publication proof earlier than 21 days before the hearing', () => {
    const rule = KY_PACK_MANIFEST.rules.find((r) => r.key === 'ky.boa.appeal_publication')
    if (rule === undefined || rule.kind !== 'notice_requirement') throw new Error('no notice rule')
    expect(rule.earliestBefore).toEqual({ unit: 'days', value: 21 })
    expect(rule.citation.label).toBe('KRS 100.263')
    expect(clockOf(rule.leadRuleKey).citation.label).toBe('KRS 424.130(1)(d)')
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
})
