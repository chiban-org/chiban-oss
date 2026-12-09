import { describe, expect, it } from 'vitest'
import { checkAdjustment } from '@/features/clocks/adjustClock'
import { resolveRuleLength } from '@/features/clocks/ruleEngine'
import { withPackForTest } from '@/features/packs/registry'
import type { ClockRule, LifecycleTransition } from '@/features/packs/schema'
import { PackManifestSchema } from '@/features/packs/schema'
import { mappedStates } from '@/features/packs/schema/lifecycle'
import { KY_PACK } from './index'

const KY_MA_CLOCK_KEYS = [
  'ky.ma.commission',
  'ky.ma.tie',
  'ky.ma.legislative',
  'ky.ma.review_window',
  'ky.ma.post_request_deadline',
  'ky.appeal.court',
]
const KY_MA_NOTICE_LEAD_KEYS = ['ky.ma.mail_lead', 'ky.ma.sign_lead', 'ky.ma.publication_lead']
const KY_MA_NOTICE_KEYS = [
  'ky.ma.notice.publication',
  'ky.ma.notice.sign',
  'ky.ma.notice.mail',
  'ky.ma.notice.council_sign',
  'ky.ma.notice.council_mail',
]

function rulesOf(keys: readonly string[]) {
  const rules = KY_PACK.manifest.rules.filter((r) => keys.includes(r.key))
  if (rules.length !== keys.length) throw new Error(`missing rules among ${keys.join(', ')}`)
  return rules
}

const KY_MA_CLOCKS = rulesOf(KY_MA_CLOCK_KEYS)
const KY_MA_NOTICES = rulesOf(KY_MA_NOTICE_KEYS).flatMap((r) =>
  r.kind === 'notice_requirement' ? [r] : [],
)

function mapAmendmentRules() {
  return rulesOf([...KY_MA_CLOCK_KEYS, ...KY_MA_NOTICE_LEAD_KEYS, ...KY_MA_NOTICE_KEYS])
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

  it('meets the ordinance deadline after a review request by the final action', () =>
    expect(rule('ky.ma.post_request_deadline').satisfiedBy).toEqual(['final_action_taken']))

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

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

function kyMaTransitions(): LifecycleTransition[] {
  const lifecycle = KY_PACK.manifest.lifecycles?.find((l) => l.key === 'ky.map_amendment')
  if (lifecycle === undefined) throw new Error('no ky.map_amendment lifecycle')
  return lifecycle.transitions
}

function stateCategoryOf(key: string) {
  const lifecycle = KY_PACK.manifest.lifecycles?.find((l) => l.key === 'ky.map_amendment')
  return lifecycle?.states.find((s) => s.key === key)?.category
}

function isLegallyEffective(t: LifecycleTransition): boolean {
  const targets = mappedStates(t.to)
  const ends = targets.some((key) => {
    const category = stateCategoryOf(key)
    return category === 'decided' || category?.startsWith('closed') === true
  })
  return (
    ends || t.reopens === true || t.operationOfLaw !== undefined || t.action.type === 'body_vote'
  )
}

function startEventLabel(key: string): string | undefined {
  return KY_PACK.manifest.events?.find((e) => e.key === key)?.label
}

function fieldChoices(transitionKey: string, field: string): [string, string][] {
  const transition = kyMaTransitions().find((t) => t.key === transitionKey)
  const action = transition?.action as {
    extraFields?: { key: string; options?: { value: string; label: string }[] }[]
  }
  const found = action.extraFields?.find((f) => f.key === field)
  return (found?.options ?? []).map((o) => [o.value, o.label])
}

describe('the Kentucky map amendment lifecycle', () => {
  it('declares a valid Kentucky manifest', () => expect(issuesOf(KY_PACK.manifest)).toEqual([]))

  it('cites a KRS section with its statute URL on every legally effective map amendment transition', () => {
    const effective = kyMaTransitions().filter(isLegallyEffective)
    expect(effective.map((t) => t.key).sort()).toEqual(
      [
        'close',
        'commission_final',
        'final_action',
        'final_action_late',
        'recommend',
        'recommendation_final',
        'record_tie',
        'request_review_late',
        'withdraw',
        'withdraw_by_applicant',
      ].sort(),
    )
    for (const t of effective) {
      expect(t.citation?.label).toMatch(/^KRS /)
      expect(t.citation?.url).toContain('statute.aspx?id=')
    }
  })

  it('labels the map amendment events with the pinned words', () => {
    expect(startEventLabel('ky.recommendation_made')).toBe('Recommendation made')
    expect(startEventLabel('ky.commission_tie_vote')).toBe('Commission tie vote')
    expect(startEventLabel('ky.review_requested')).toBe('Review by the legislative body requested')
  })

  it('states both parts of each fallback finding', () =>
    expect(new Map(fieldChoices('recommend', 'plan_finding'))).toEqual(
      new Map([
        ['agrees_with_plan', 'The amendment agrees with the comprehensive plan'],
        [
          'existing_zoning_inappropriate',
          'The existing zoning is inappropriate and the proposed zoning is appropriate',
        ],
        [
          'major_changes_unanticipated',
          'Major economic, physical or social changes in the area, not anticipated in the comprehensive plan, have substantially altered its basic character',
        ],
      ]),
    ))

  it('drops the old satisfier flags', () =>
    expect(KY_MA_CLOCKS.filter((r) => 'satisfiedByDecision' in r)).toEqual([]))

  it('fires both deemed outcomes on finality', () =>
    expect(
      kyMaTransitions()
        .filter((t) => t.operationOfLaw !== undefined)
        .map((t) => t.operationOfLaw?.trigger),
    ).toEqual(['on_finality', 'on_finality']))
})
