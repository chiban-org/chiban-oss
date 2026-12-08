import { describe, expect, it } from 'vitest'
import { recipientRoleLabel } from '@/features/abutters/recipientRoleLabels'
import { computeRuleDue } from '@/features/clocks/ruleEngine'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import { withPackForTest } from '@/features/packs/registry'
import { routeFromNode } from '@/features/packs/schema/appealRoutes'
import type { CivilDate } from '@/types/civilDate'
import { KY_APPEAL_RIGHTS } from './appealRights'
import { KY_PACK } from './index'
import { KY_PACK_MANIFEST } from './manifest'
import { KY_PERMIT_REVIEW_KEYS } from './restrictionClassifications'

const d = (s: string) => s as CivilDate

function clockOf(key: string) {
  const rule = KY_PACK_MANIFEST.rules.find((r) => r.key === key)
  if (rule === undefined || rule.kind !== 'clock') throw new Error(`no clock ${key}`)
  return rule
}

function noticeOf(key: string) {
  const rule = KY_PACK_MANIFEST.rules.find((r) => r.key === key)
  if (rule === undefined || rule.kind !== 'notice_requirement') throw new Error(`no notice ${key}`)
  return rule
}

function classificationOf(key: string) {
  const found = KY_PACK_MANIFEST.classifications.find((c) => c.key === key)
  if (found === undefined) throw new Error(`no classification ${key}`)
  return found
}

const CLOCKS = [
  ['ky.boa.appeal_publication_lead', 'acceptance_meeting_set', 7, 'before', 'KRS 424.130(1)(d)'],
  ['ky.cu.mail_lead', 'acceptance_meeting_set', 14, 'before', 'KRS 100.237(6)'],
  ['ky.aa.letter_lead', 'acceptance_meeting_set', 7, 'before', 'KRS 100.263'],
  ['ky.aa.decision', 'application_received', 60, 'after', 'KRS 100.263'],
  ['ky.appeal.admin_to_boa', 'administrative_decision', 30, 'after', 'KRS 100.261'],
  ['ky.appeal.boa_court', 'board_vote', 30, 'after', 'KRS 100.347(1), (5)'],
] as const

const BOARD_KEYS = ['ky.boa_variance', 'ky.boa_conditional_use', 'ky.boa_admin_appeal'] as const

describe('Kentucky Board of Adjustment clocks', () => {
  it.each(CLOCKS)('%s starts on %s, runs %i days %s, cites %s', (key, start, days, dir, label) => {
    const rule = clockOf(key)
    expect(rule.startEvent).toBe(start)
    expect(rule.length).toEqual({ unit: 'days', value: days })
    expect(rule.direction).toBe(dir)
    expect(rule.citation.label).toBe(label)
    expect(new URL(rule.citation.url ?? '').host).toBe('apps.legislature.ky.gov')
  })

  it('decides an administrative appeal within 60 days and meets the clock by deciding', () => {
    const rule = clockOf('ky.aa.decision')
    expect(rule.clockType).toBe('action_due')
    expect(rule.whose).toBe('board')
    expect(rule.satisfiedBy).toEqual(['decided', 'issued'])
    expect(rule.consequence.kind).toBe('none_stated')
  })

  it('counts the appeal to the board from the decision and says the receipt date governs', () => {
    const rule = clockOf('ky.appeal.admin_to_boa')
    expect(rule.clockType).toBe('filing_window')
    expect(rule.whose).toBe('third_party')
    expect(rule.consequence.kind).toBe('appeal_untimely')
    expect(rule.extension).toEqual({
      allowed: false,
      note: "30 days after the appellant or agent receives notice of the official's action (KRS 100.261). Chiban shows the window from the decision date, the earliest day notice can arrive; at filing the form records the receipt date and the late-filing warning counts from it.",
    })
    expect(KY_PACK_MANIFEST.roles.rules.adminAppealToBoard).toBe('ky.appeal.admin_to_boa')
  })

  it('never extends the Circuit Court window for an office closure', () => {
    const rule = clockOf('ky.appeal.boa_court')
    expect(rule.clockType).toBe('filing_window')
    expect(rule.consequence.kind).toBe('appeal_untimely')
    expect(rule.closureRelief).toBe(false)
    expect(rule.allowedAdjustments).toEqual([])
    const closed = buildTownCalendar(KY_PACK, [
      { kind: 'one_off', closedOn: d('2027-05-07'), reason: 'Water main', removedOn: null },
    ])
    expect(computeRuleDue(rule, { unit: 'days', value: 30 }, d('2027-04-07'), closed)).toEqual({
      due: '2027-05-07',
      rolledFrom: null,
    })
  })
})

describe('Kentucky Board of Adjustment notices', () => {
  it('bounds publication proof between 7 and 21 days before the hearing', () => {
    for (const notice of ['ky.boa.appeal_publication', 'ky.boa.hearing_publication']) {
      const rule = noticeOf(notice)
      expect(rule.earliestBefore).toEqual({ unit: 'days', value: 21 })
      expect(rule.leadRuleKey).toBe('ky.boa.appeal_publication_lead')
    }
    for (const key of BOARD_KEYS)
      expect(
        classificationOf(key).noticeRequirementKeys.filter((k) =>
          ['ky.boa.appeal_publication', 'ky.boa.hearing_publication'].includes(k),
        ),
      ).toHaveLength(1)
  })

  it('mails conditional use notice 14 days ahead only within or abutting a residential district', () => {
    const rule = noticeOf('ky.cu.notice.mail')
    expect(rule.onlyWhen).toBe('ky.residential_district')
    expect(rule.channel).toBe('first_class_mail')
    expect(rule.leadRuleKey).toBe('ky.cu.mail_lead')
    expect(rule.recipients).toEqual({
      roles: [
        'applicant',
        'administrative_official',
        'abutter_owner',
        'condo_association_officer',
        'municipal_reviewing_authority',
      ],
    })
    const determination = KY_PACK_MANIFEST.determinations.find(
      (x) => x.key === 'ky.residential_district',
    )
    expect(determination?.answers.map((a) => [a.key, a.satisfies])).toEqual([
      ['within_or_abutting', true],
      ['not_near', false],
    ])
    expect(determination?.citation.label).toBe('KRS 100.237(6)')
  })

  it('writes to the appellant and the administrative official a week before the hearing', () => {
    const rule = noticeOf('ky.aa.notice.letters')
    expect(rule.recipients).toEqual({ roles: ['applicant', 'administrative_official'] })
    expect(rule.leadRuleKey).toBe('ky.aa.letter_lead')
  })

  it('labels the administrative official recipient in staff views', () => {
    expect(withPackForTest(KY_PACK, () => recipientRoleLabel('administrative_official'))).toBe(
      'Administrative official',
    )
  })
})

describe('Kentucky Board of Adjustment classifications', () => {
  it('declares the three proceedings before the Board of Adjustment with a hearing', () => {
    for (const key of BOARD_KEYS) {
      const c = classificationOf(key)
      expect(c.boardKind).toBe('board_of_adjustment')
      expect(c.hearing).toBe('required')
      expect(c.requiredSubsteps).toEqual([{ state: 'under_review', key: 'hearing' }])
      expect(c.abutters?.strategyKey).toBe('ky.abutters.touching.v1')
      expect(c.abutters?.resolverKey).toBe('ky.recipients.v1')
      expect(c.mandatoryRuleKeys).toEqual(
        expect.arrayContaining(['ky.boa.appeal_publication_lead', 'ky.appeal.boa_court']),
      )
    }
  })

  it('binds the conditional use annual review and its hearing notice', () => {
    const cup = classificationOf('ky.boa_conditional_use')
    expect(KY_PERMIT_REVIEW_KEYS.length).toBeGreaterThan(0)
    expect(cup.mandatoryRuleKeys).toEqual(expect.arrayContaining([...KY_PERMIT_REVIEW_KEYS]))
    expect(cup.mandatoryRuleKeys).toContain('ky.cu.mail_lead')
    expect(cup.noticeRequirementKeys).toContain('ky.cu.notice.mail')
    expect(cup.landUseRestriction).toBe('on_approval')
    expect(classificationOf('ky.boa_variance').landUseRestriction).toBe('on_approval')
  })

  it('binds the administrative appeal letters, decision clock and appeal window', () => {
    const aa = classificationOf('ky.boa_admin_appeal')
    expect(aa.mandatoryRuleKeys).toEqual(
      expect.arrayContaining(['ky.aa.letter_lead', 'ky.aa.decision', 'ky.appeal.admin_to_boa']),
    )
    expect(aa.noticeRequirementKeys).toContain('ky.aa.notice.letters')
    expect(aa.abutters?.roles).toEqual(['applicant', 'administrative_official'])
  })

  it('routes every decision to Circuit Court in 30 days', () => {
    expect(
      KY_PACK.appealRoutes.map((r) => [routeFromNode(r), r.node, r.windowRuleKey, r.lifecycle]),
    ).toEqual([
      ['administrative_decision', 'board_appeal', 'ky.appeal.admin_to_boa', 'ky.board_appeal'],
      [null, null, 'ky.appeal.admin_to_boa', 'ky.board_appeal'],
      [null, null, null, 'ky.building_appeal'],
      ['appeals_decision', 'court_petition', 'ky.appeal.boa_court', 'ky.court_petition'],
      ['legislative_decision', 'court_petition', 'ky.appeal.court', 'ky.court_petition'],
      ['planning_decision', 'court_petition', 'ky.appeal.court', 'ky.court_petition'],
    ])
    for (const route of KY_PACK.appealRoutes.filter((r) => r.windowRuleKey !== null))
      expect(clockOf(route.windowRuleKey ?? '').length).toEqual({ unit: 'days', value: 30 })
  })

  it('states aggrieved and same-zone standing, venue and parties', () => {
    const bodies = [
      [KY_APPEAL_RIGHTS.board, '(KRS 100.347(1), (4), (5))'],
      [KY_APPEAL_RIGHTS.commission, '(KRS 100.347(2), (4), (5))'],
      [KY_APPEAL_RIGHTS.legislative, '(KRS 100.347(3), (4), (5))'],
    ] as const
    for (const [text, subsection] of bodies) {
      expect(text).toContain('claiming to be injured or aggrieved by this decision')
      expect(text).toContain('same zone')
      expect(text).toContain('Circuit Court of the county')
      expect(text).toContain('owner of the property and the applicants')
      expect(text).toContain(subsection)
    }
    expect(KY_APPEAL_RIGHTS.board).toBe(
      "A person or entity claiming to be injured or aggrieved by this decision who owns real property in the same zone as the property may appeal this decision to the Circuit Court of the county where the property lies within 30 days after the board's vote. The Board of Adjustment, the owner of the property and the applicants must be made parties (KRS 100.347(1), (4), (5)).",
    )
    for (const key of BOARD_KEYS)
      expect(classificationOf(key).appealRights).toBe(KY_APPEAL_RIGHTS.board)
    expect(classificationOf('ky.map_amendment').appealRights).toBe(KY_APPEAL_RIGHTS.legislative)
  })
})
