import { describe, expect, it } from 'vitest'
import {
  type CitationRule,
  CitationRuleSchema,
  type PackManifest,
  PackManifestSchema,
  type StatePack,
} from '@/features/packs/schema'
import { XX_CITATION } from '@/test/packs/xx/citation'

function citationRuleOf(pack: StatePack): CitationRule {
  const rule = pack.manifest.rules.find((r) => r.kind === 'citation')
  if (rule?.kind !== 'citation') throw new Error('no citation rule')
  return rule
}

function withCitationRule(patch: Partial<CitationRule>): PackManifest {
  const manifest = XX_CITATION.manifest
  return {
    ...manifest,
    rules: manifest.rules.map((r) => (r.kind === 'citation' ? { ...r, ...patch } : r)),
  }
}

function withoutBoardType(key: string): PackManifest {
  const manifest = XX_CITATION.manifest
  return { ...manifest, boardTypes: manifest.boardTypes.filter((b) => b.key !== key) }
}

function issuesOf(manifest: PackManifest): string[] {
  return PackManifestSchema.safeParse(manifest).error?.issues.map((i) => i.message) ?? []
}

describe('the citation rule kind', () => {
  it('accepts the xx citation variant', () => {
    expect(PackManifestSchema.safeParse(XX_CITATION.manifest).success).toBe(true)
  })

  it('refuses a building code offer', () => {
    const rule = {
      ...citationRuleOf(XX_CITATION),
      offers: [{ key: 'b', label: 'B', provisionKinds: ['building_code'], when: [] }],
    }
    expect(CitationRuleSchema.safeParse(rule).success).toBe(false)
  })

  it.each([
    [
      'responseRuleKey',
      'xx.enf.citation_appeal',
      'citation xx.enf.citation responseRuleKey xx.enf.citation_appeal must be an action_due clock started by citation_issued, counted after, in days',
    ],
    [
      'hearingNoticeRuleKey',
      'xx.enf.citation_response',
      'citation xx.enf.citation hearingNoticeRuleKey xx.enf.citation_response must be a notice_lead clock started by citation_hearing_scheduled, counted before, in days',
    ],
    [
      'appealRuleKey',
      'xx.enf.citation_response',
      'citation xx.enf.citation appealRuleKey xx.enf.citation_response must be a filing_window clock started by final_order_entered, counted after, in days',
    ],
  ])('refuses a wrong %s', (field, value, message) => {
    expect(issuesOf(withCitationRule({ [field]: value }))).toContain(message)
  })

  it('needs one enforcement board type', () => {
    expect(issuesOf(withoutBoardType('code_board'))).toContain(
      'citation xx.enf.citation needs exactly one board type with function enforcement',
    )
  })

  it('refuses an offer naming an undeclared option', () => {
    expect(
      issuesOf(
        withCitationRule({
          offers: [
            {
              key: 'ordinance',
              label: 'O',
              provisionKinds: ['other_local_ordinance'],
              when: [{ option: 'xx.nope', is: true }],
            },
          ],
        }),
      ),
    ).toContain('citation xx.enf.citation offer ordinance names undeclared local option xx.nope')
  })

  it('refuses a business day unit naming an undeclared option', () => {
    const manifest = XX_CITATION.manifest
    const rules = manifest.rules.map((r) =>
      r.key === 'xx.enf.citation_response' && r.kind === 'clock'
        ? {
            ...r,
            length: {
              unit: 'days_or_business_days' as const,
              value: 7,
              businessDaysWhen: { option: 'xx.nope', is: true },
            },
          }
        : r,
    )
    expect(issuesOf({ ...manifest, rules })).toContain(
      'clock xx.enf.citation_response: businessDaysWhen names undeclared local option xx.nope',
    )
  })

  it('refuses a response clock counted in a length other than days', () => {
    const manifest = XX_CITATION.manifest
    const rules = manifest.rules.map((r) =>
      r.key === 'xx.enf.citation_response' && r.kind === 'clock'
        ? { ...r, length: { unit: 'months' as const, value: 1 } }
        : r,
    )
    expect(issuesOf({ ...manifest, rules })).toContain(
      'citation xx.enf.citation responseRuleKey xx.enf.citation_response must be an action_due clock started by citation_issued, counted after, in days',
    )
  })

  it('refuses a second citation rule key', () => {
    const manifest = XX_CITATION.manifest
    const second = { ...citationRuleOf(XX_CITATION), key: 'xx.enf.citation_two' }
    expect(issuesOf({ ...manifest, rules: [...manifest.rules, second] })).toContain(
      'a pack declares at most one citation rule key; found xx.enf.citation, xx.enf.citation_two',
    )
  })
})
