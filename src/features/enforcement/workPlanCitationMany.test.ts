import { describe, expect, it } from 'vitest'
import type { CaseCitationView, CasePlanCitation } from '@/features/citations/citationPlan'
import { EVERY_CASE_ABILITY } from '@/features/enforcement/caseNextStep'
import { planCaseWork } from '@/features/enforcement/workPlan'
import { OPEN_FINDING, planInput } from '@/test/casePlan'
import { stagedView } from '@/test/citationViews'
import type { CivilDate } from '@/types/civilDate'

const EVERY = { abilities: EVERY_CASE_ABILITY, responsible: 'Sam Clerk' }

function view(
  id: string,
  status: string,
  more: { hearing?: Record<string, unknown>; finalOrder?: Record<string, unknown> } = {},
): CaseCitationView {
  return stagedView({
    citation: { id, number: `CT-${id}`, state: status, responseDue: { due: '2027-03-12' } },
    hearing:
      more.hearing === undefined
        ? null
        : {
            id: `h-${id}`,
            status: 'scheduled',
            noticeSentOn: null,
            noticeDue: { due: '2027-04-06' },
            meetingDate: '2027-04-13',
            meetingStatus: 'scheduled',
            ...more.hearing,
          },
    finalOrder:
      more.finalOrder === undefined
        ? null
        : {
            id: `fo-${id}`,
            kind: 'default_no_response',
            noticeSentOn: null,
            appealDue: null,
            remedyDueOn: null,
            remedyResult: null,
            appealFiledOn: null,
            ...more.finalOrder,
          },
  }) as unknown as CaseCitationView
}

function withViews(views: CaseCitationView[], today: string) {
  const latest = views.filter((v) => v.stage !== 'withdrawn').at(-1) ?? null
  const plan: CasePlanCitation = {
    offered: true,
    entries: [],
    meetings: [],
    citation: latest?.citation ?? null,
    hearing: latest?.hearing ?? null,
    finalOrder: latest?.finalOrder ?? null,
    citations: views,
    boardName: 'Vellmora Code Board',
  }
  return planInput('violation_found', {
    today: today as CivilDate,
    findings: OPEN_FINDING,
    citation: plan,
  })
}

describe('a case with more than one citation', () => {
  it('keeps an older citation awaiting its hearing notice when a newer one is paid', () => {
    const plan = planCaseWork(
      withViews([view('a', 'hearing_requested', { hearing: {} }), view('b', 'paid')], '2027-04-01'),
      EVERY,
    )
    expect(plan.now?.action).toEqual({ kind: 'record_citation_hearing_notice', hearingId: 'h-a' })
    expect(plan.due).toMatchObject({ key: 'citation_hearing_notice', date: '2027-04-06' })
  })

  it('acts on the citation that needs the town and shows the earliest date across citations', () => {
    const plan = planCaseWork(
      withViews(
        [view('a', 'issued'), view('b', 'hearing_requested', { hearing: {} })],
        '2027-03-08',
      ),
      EVERY,
    )
    expect(plan.now?.action).toEqual({ kind: 'record_citation_hearing_notice', hearingId: 'h-b' })
    expect(plan.due).toMatchObject({ key: 'citation_response', date: '2027-03-12' })
  })

  it('does not offer a new citation while another one is open', () => {
    const plan = planCaseWork(
      withViews([view('a', 'issued'), view('b', 'paid')], '2027-03-08'),
      EVERY,
    )
    expect(plan.remedies).not.toContainEqual({ kind: 'issue_citation' })
  })

  it('does not ask to resolve the case while another citation is still running', () => {
    const done = view('a', 'final_order', { finalOrder: { noticeSentOn: '2027-03-15' } })
    const waiting = planCaseWork(withViews([done, view('b', 'issued')], '2027-03-20'), EVERY)
    expect(waiting.now?.key).toBe('citation.response')
    const noticed = view('b', 'hearing_requested', { hearing: { noticeSentOn: '2027-04-02' } })
    const before = planCaseWork(withViews([done, noticed], '2027-04-05'), EVERY)
    expect(before.now?.key).toBe('citation.hearing')
  })
})
