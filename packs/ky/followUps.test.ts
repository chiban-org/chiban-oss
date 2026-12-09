import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import type { ClockRule, LandUseRestriction, StatePack } from '@/features/packs/schema'

const KY = packById('ky')
const KY_CERTIFICATE_KEY = 'ky.lurc.certificate'
const KY_MAP_UPDATE_KEY = 'ky.lurc.map_update'
const KY_PLAT_RECORDED = 'ky.plat_recorded'

interface RestrictionDeclaration {
  landUseRestriction: LandUseRestriction
  ruleKeys: readonly string[]
  restrictionExemptDetermination?: string
}

const ON_APPROVAL: RestrictionDeclaration = {
  landUseRestriction: 'on_approval',
  ruleKeys: [KY_CERTIFICATE_KEY],
}

const KY_RESTRICTION_CLASSIFICATIONS: Readonly<Record<string, RestrictionDeclaration>> = {
  'ky.map_amendment': {
    landUseRestriction: 'on_conditions',
    ruleKeys: [KY_CERTIFICATE_KEY, KY_MAP_UPDATE_KEY],
  },
  'ky.boa_variance': ON_APPROVAL,
  'ky.boa_conditional_use': ON_APPROVAL,
  'ky.plat_preliminary': { ...ON_APPROVAL, restrictionExemptDetermination: KY_PLAT_RECORDED },
}

function clockOf(pack: StatePack, key: string): ClockRule {
  const latest = pack.manifest.rules
    .filter((r): r is ClockRule => r.kind === 'clock' && r.key === key)
    .sort((a, b) => b.version - a.version)[0]
  if (latest === undefined) throw new TypeError(`no clock ${key}`)
  return latest
}

describe('Kentucky land use restriction follow-ups', () => {
  it('declares both follow-ups at 30 days from final action, citing KRS 100.3681', () => {
    for (const key of [KY_CERTIFICATE_KEY, KY_MAP_UPDATE_KEY]) {
      const rule = clockOf(KY, key)
      expect(rule).toMatchObject({
        clockType: 'action_due',
        startEvent: 'final_action_taken',
        length: { unit: 'days', value: 30 },
        cancelledBy: 'final_action_taken',
        allowedAdjustments: [],
      })
      expect(rule.citation.url).toBe(
        'https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=26808',
      )
      expect(rule.consequence.kind).toBe('none_stated')
    }
  })

  it('names both roles and the fee', () => {
    expect(KY.manifest.roles.rules).toMatchObject({
      restrictionCertificate: KY_CERTIFICATE_KEY,
      officialMapUpdate: KY_MAP_UPDATE_KEY,
    })
    expect(KY.restrictionFee).toEqual({
      filingFeeCode: 'clerk_restriction_filing',
      completionFeeCode: 'clerk_restriction_completion',
      completionMaxCents: 1050,
      citation: {
        label: 'KRS 100.3681(2)',
        url: 'https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=26808',
      },
    })
  })

  it('every declared classification named in KY_RESTRICTION_CLASSIFICATIONS carries its restriction and keys', () => {
    for (const c of KY.manifest.classifications) {
      const want = KY_RESTRICTION_CLASSIFICATIONS[c.key]
      if (want === undefined) continue
      expect(c.landUseRestriction).toBe(want.landUseRestriction)
      expect(c.mandatoryRuleKeys).toEqual(expect.arrayContaining([...want.ruleKeys]))
      expect(c.restrictionExemptDetermination).toBe(want.restrictionExemptDetermination)
    }
    expect(Object.keys(KY_RESTRICTION_CLASSIFICATIONS)).toContain('ky.map_amendment')
    const mapAmendment = KY.manifest.classifications.find((c) => c.key === 'ky.map_amendment')
    expect(mapAmendment?.landUseRestriction).toBe('on_conditions')
  })

  it('every starter for a restriction classification collects both clerk lines at intake', () => {
    const restricted = KY.starters.filter(
      (s) => KY_RESTRICTION_CLASSIFICATIONS[s.applicationType.classification] !== undefined,
    )
    expect(restricted.length).toBeGreaterThan(0)
    for (const s of restricted) {
      expect(s.applicationType.payTiming).toBe('at_intake')
      expect(s.feeSchedule.lines.map((l) => l.code)).toEqual(
        expect.arrayContaining(['clerk_restriction_filing', 'clerk_restriction_completion']),
      )
    }
  })

  it('a preliminary plat already recorded with the clerk is exempt from the certificate (KRS 100.3681(1))', () => {
    expect(KY_RESTRICTION_CLASSIFICATIONS['ky.plat_preliminary']).toMatchObject({
      landUseRestriction: 'on_approval',
      restrictionExemptDetermination: KY_PLAT_RECORDED,
    })
    const recorded = KY.manifest.determinations.find((d) => d.key === KY_PLAT_RECORDED)
    expect(recorded?.citation).toEqual({
      label: 'KRS 100.3681(1)',
      url: 'https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=26808',
    })
    expect(recorded?.answers.map((a) => [a.key, a.satisfies])).toEqual([
      ['recorded', true],
      ['unrecorded', false],
    ])
  })
})
