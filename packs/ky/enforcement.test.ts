import { describe, expect, it } from 'vitest'
import { packCitationRule } from '@/features/citations/citationRule'
import { withPackForTest } from '@/features/packs/registry'
import { KY_PACK } from './index'
import { KY_ORDER_TEXTS } from './orderTexts'
import { KY_PENALTY_KEY } from './rules/enforcement'

const ENFORCEMENT = 'ky.enforcement_zoning'

describe('Kentucky court enforcement', () => {
  it('fines a zoning violation $10 to $500 a day through the court', () => {
    const rule = KY_PACK.manifest.rules.find((r) => r.key === KY_PENALTY_KEY)
    expect(rule).toEqual({
      kind: 'civil_penalty',
      key: 'ky.enf.penalty',
      version: 1,
      label: 'Fine for a zoning violation',
      citation: {
        label: 'KRS 100.991(1)',
        url: 'https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=26891',
      },
      model: 'range_daily',
      categories: [
        {
          key: 'zoning_violation',
          label: 'Violation of the zoning regulations, each day a separate offense',
          minCentsPerDay: 1000,
          maxCentsPerDay: 50000,
        },
      ],
      aggravations: [],
      accrual: null,
      imposedBy: 'court',
      overridePolicy: { policy: 'fixed' },
    })
    expect(KY_PACK.manifest.roles.rules.enforcementPenalty).toBe(KY_PENALTY_KEY)
    expect(KY_PACK.manifest.roles.classifications.enforcement).toEqual([ENFORCEMENT])
    const classification = KY_PACK.manifest.classifications.find((c) => c.key === ENFORCEMENT)
    expect(classification?.mandatoryRuleKeys).toEqual([KY_PENALTY_KEY])
    expect(classification?.directIssueAllowed).toBe(false)
  })

  it('offers citations only through the code enforcement board citation rule', () => {
    withPackForTest(KY_PACK, () => {
      expect(packCitationRule()?.key).toBe('ky.ceb.citation')
    })
    const citations = KY_PACK.manifest.rules.filter((r) => r.kind === 'citation')
    expect(citations.map((r) => r.key)).toEqual(['ky.ceb.citation'])
    const enforcement = KY_PACK.manifest.classifications.find((c) => c.key === ENFORCEMENT)
    expect(enforcement?.mandatoryRuleKeys).not.toContain('ky.ceb.citation')
  })

  it('words the orders for the city and its administrative official', () => {
    expect(KY_PACK.orderTexts).toEqual(KY_ORDER_TEXTS)
    expect(KY_ORDER_TEXTS).toEqual({
      motionNotice:
        'If the violation is not corrected within the time this notice gives, the city may ask the court to enforce the zoning regulations.',
      lienWarning:
        'If the violation is not corrected, the city may take further enforcement action.',
      ceaseSentence: 'You must stop the activity described in this notice immediately.',
      noticeOfViolationIntro:
        'The city or county has found a violation at this property. This notice describes what was found.',
      noticeOfViolationRequest:
        'Please contact the administrative official to discuss how the violation will be corrected.',
    })
  })

  it('states the whole KRS 65.8808(3) bar on the code enforcement board option', () => {
    const option = KY_PACK.manifest.localOptions.options.find(
      (o) => o.key === 'code_enforcement_board',
    )
    const help = option !== undefined && 'help' in option ? (option.help ?? '') : ''
    expect(help).toContain('criminal offense or a moving motor vehicle offense')
    expect(help).toContain('criminal littering under KRS 433.753')
    expect(help).toContain('littering of public waters under KRS 433.757')
    expect(help).toContain('(KRS 65.8808(3))')
  })
})
