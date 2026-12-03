import { describe, expect, it } from 'vitest'
import { checkAdjustment } from '@/features/clocks/adjustClock'
import { resolveRuleLength } from '@/features/clocks/ruleEngine'
import { withPackForTest } from '@/features/packs/registry'
import { type ClockRule, PackManifestSchema } from '@/features/packs/schema'
import { KY_PACK } from './index'
import { KY_MA_CLOCKS } from './rules/mapAmendment'
import { KY_MA_NOTICE_LEADS, KY_MA_NOTICES } from './rules/mapAmendmentNotices'

function mapAmendmentRules() {
  return [...KY_MA_CLOCKS, ...KY_MA_NOTICE_LEADS, ...KY_MA_NOTICES]
}

function rule(key: string): ClockRule {
  const found = KY_PACK.manifest.rules.find((r) => r.key === key)
  if (found?.kind !== 'clock') throw new Error(`no clock ${key}`)
  return found
}

const factsWith = (localOptions: Record<string, string>) => ({
  classification: null,
  dwellingUnits: null,
  afterTheFact: false,
  localOptions,
})

describe('the Kentucky map amendment data', () => {
  it('declares a valid Kentucky manifest', () => {
    expect(PackManifestSchema.safeParse(KY_PACK.manifest).error?.issues ?? []).toEqual([])
  })

  it('cites a KRS section with its statute URL on every map amendment rule', () =>
    expect(
      mapAmendmentRules().filter(
        (r) =>
          !/^KRS /.test(r.citation.label) || r.citation.url?.includes('statute.aspx?id=') !== true,
      ),
    ).toEqual([]))

  it.each([
    ['60', 60],
    ['90', 90],
    ['120', 120],
  ])('runs the commission clock %s days', (value, days) =>
    withPackForTest(KY_PACK, () =>
      expect(
        resolveRuleLength(
          rule('ky.ma.commission'),
          factsWith({ commission_recommendation_days: value }),
          null,
          undefined,
        ).value,
      ).toBe(days),
    ))

  it('refuses every adjustment of the 90-day clock', () =>
    expect(
      (['extension', 'waiver', 'statutory_exception'] as const).map((kind) =>
        checkAdjustment(rule('ky.ma.legislative'), { kind, applicantConsent: true }),
      ),
    ).not.toContain(null))

  it('refuses every adjustment of the Circuit Court window', () =>
    expect(
      (['extension', 'waiver', 'statutory_exception'] as const).map((kind) =>
        checkAdjustment(rule('ky.appeal.court'), { kind, applicantConsent: true }),
      ),
    ).toEqual(['adjustment_not_allowed', 'adjustment_not_allowed', 'adjustment_not_allowed']))

  it('allows only the consent-evidenced waiver of the commission clock', () =>
    expect(
      (['extension', 'statutory_exception'] as const).map((kind) =>
        checkAdjustment(rule('ky.ma.commission'), { kind, applicantConsent: true }),
      ),
    ).toEqual(['adjustment_not_allowed', 'adjustment_not_allowed']))

  it('meets the ordinance deadline after a review request by the council decision', () =>
    expect(rule('ky.ma.post_request_deadline').satisfiedByDecision).toBe(true))

  it('keeps a town office closure from moving the Circuit Court window', () =>
    expect(rule('ky.appeal.court').closureRelief).toBe(false))

  it('says the certificate of mailing is signed by a commission officer on both mailed notices', () =>
    expect(
      KY_MA_NOTICES.filter((n) => n.proofMethodLabels !== undefined).map((n) => [
        n.key,
        n.proofMethodLabels,
      ]),
    ).toEqual(
      ['ky.ma.notice.mail', 'ky.ma.notice.council_mail'].map((key) => [
        key,
        {
          certificate_of_mailing:
            'Certificate of mailing signed by the commission secretary or another commission officer (KRS 100.212(2))',
        },
      ]),
    ))

  it('names Thomas in the 90-day clock text', () =>
    expect(rule('ky.ma.legislative').consequence.text).toContain('Thomas'))
})
