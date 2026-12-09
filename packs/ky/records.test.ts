import { describe, expect, it } from 'vitest'
import { KY_PACK } from './index'
import { KY_PACK_MANIFEST } from './manifest'
import { KY_DELAY_INSPECTION, KY_RESIDENCY } from './records'

function clockOf(key: string) {
  const rule = KY_PACK_MANIFEST.rules.find((r) => r.key === key)
  if (rule === undefined || rule.kind !== 'clock') throw new Error(`no clock ${key}`)
  return rule
}

describe('Kentucky records requests', () => {
  it('lists the KRS 61.870(10) categories with news-gathering outside the statement', () => {
    expect(KY_RESIDENCY.categories.map((c) => c.key)).toEqual([
      'individual',
      'domestic_business',
      'foreign_business',
      'employed_in_state',
      'property_owner',
      'authorized_agent',
      'news_gathering',
    ])
    expect(KY_RESIDENCY.categories.filter((c) => !c.inStatement).map((c) => c.key)).toEqual([
      'news_gathering',
    ])
    expect(KY_RESIDENCY.citation).toBe('KRS 61.872(2)(a)')
  })

  it('cites each residency category to its own KRS 61.870(10) paragraph, (a) to (g)', () => {
    expect(KY_RESIDENCY.categories.map((c) => c.citation)).toEqual(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((p) => `KRS 61.870(10)(${p})`),
    )
    expect(KY_RESIDENCY.categories[0]?.label).toBe('An individual residing in Kentucky')
  })

  it('cites KRS 61.872(5) for the place and time of inspection on a delay statement', () => {
    expect(KY_DELAY_INSPECTION).toEqual({ citation: 'KRS 61.872(5)' })
  })

  it('answers an open records request in 5 business days', () => {
    const rule = clockOf('ky.records.response')
    expect(rule.startEvent).toBe('rtk_request_received')
    expect(rule.whose).toBe('official')
    expect(rule.length).toEqual({ unit: 'business_days', value: 5 })
    expect(rule.consequence).toEqual({
      kind: 'none_stated',
      text: 'KRS 61.880(1) requires a written decision within 5 days, excepting Saturdays, Sundays and legal holidays. The request shows as overdue.',
    })
    expect(rule.extension.allowed).toBe(false)
    expect(rule.waivable).toBe(false)
    expect(rule.citation).toEqual({
      label: 'KRS 61.880(1)',
      url: 'https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=51394',
    })
  })

  it('counts a stated delay to the earliest date the town gave', () => {
    const rule = clockOf('ky.records.delay')
    expect(rule.startEvent).toBe('rtk_time_statement')
    expect(rule.length).toEqual({ unit: 'stated_date' })
    expect(rule.consequence).toEqual({
      kind: 'none_stated',
      text: 'The earliest date the town gave for records in active use, in storage or not otherwise available has passed.',
    })
    expect(rule.extension).toEqual({
      allowed: false,
      note: 'A delay beyond 5 days needs a detailed explanation of the cause and the place, time and earliest date (KRS 61.872(5)).',
    })
    expect(rule.citation.url).toBe(
      'https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=51391',
    )
  })

  it('asks for no acknowledgement', () => {
    expect(KY_PACK.recordsRequests.acknowledgement).toBe(false)
    expect(KY_PACK.recordsRequests.residency).toEqual(KY_RESIDENCY)
    expect(KY_PACK.recordsRequests.delayInspection).toEqual(KY_DELAY_INSPECTION)
  })

  it('lists one exemption per KRS 61.878(1) paragraph', () => {
    const keys = KY_PACK.rtkExemptions.map((e) => e.key)
    expect(keys.length).toBeGreaterThanOrEqual(10)
    expect(new Set(keys).size).toBe(keys.length)
    for (const exemption of KY_PACK.rtkExemptions) {
      expect(exemption.key).toMatch(/^ky\.ora\.61_878_1\.[a-z]$/)
      expect(exemption.citation.label.startsWith('KRS 61.878(1)(')).toBe(true)
      expect(exemption.citation.label).toBe(`KRS 61.878(1)(${exemption.paragraph})`)
      expect(exemption.key.endsWith(`.${exemption.paragraph}`)).toBe(true)
      expect(exemption.citation.url).toBe(
        'https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=56330',
      )
    }
  })

  it('binds the response and delay clocks to the records request lifecycle', () => {
    const lifecycle = (KY_PACK_MANIFEST.lifecycles ?? []).find(
      (l) => l.key === 'ky.records_request',
    )
    expect(lifecycle?.clockRules).toEqual(['ky.records.response', 'ky.records.delay'])
  })
})
