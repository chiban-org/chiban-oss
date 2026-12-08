import { describe, expect, it } from 'vitest'
import type { CasePlanCitation } from '@/features/citations/citationPlan'
import { EVERY_CASE_ABILITY } from '@/features/enforcement/caseNextStep'
import { planCaseWork } from '@/features/enforcement/workPlan'
import { OPEN_FINDING, planInput, planState } from '@/test/casePlan'
import { stagedView } from '@/test/citationViews'
import type { CivilDate } from '@/types/civilDate'

const EVERY = { abilities: EVERY_CASE_ABILITY, responsible: 'Sam Clerk' }
const CITATION_ID = 'ct1'

function citationOf(fields: Record<string, unknown>): CasePlanCitation['citation'] {
  return {
    id: CITATION_ID,
    number: 'CT-2027-0001',
    status: 'issued',
    responseDue: { due: '2027-03-12' },
    ...fields,
  } as unknown as CasePlanCitation['citation']
}

function withCitation(
  citation: Record<string, unknown> | null,
  today: string,
  extra: Partial<CasePlanCitation> = {},
) {
  const row = citation === null ? null : citationOf(citation)
  const hearing = extra.hearing ?? null
  const finalOrder = extra.finalOrder ?? null
  return planInput('violation_found', {
    today: today as CivilDate,
    findings: OPEN_FINDING,
    citation: {
      offered: false,
      entries: [],
      meetings: [],
      citation: row,
      hearing,
      finalOrder,
      citations: row === null ? [] : [stagedView({ citation: row, hearing, finalOrder })],
      boardName: 'Vellmora Code Board',
      ...extra,
    },
  })
}

function hearing(fields: Record<string, unknown>): CasePlanCitation['hearing'] {
  return {
    id: 'h1',
    status: 'scheduled',
    noticeSentOn: null,
    noticeDue: { due: '2027-04-06' },
    meetingDate: '2027-04-13',
    meetingStatus: 'scheduled',
    ...fields,
  } as unknown as CasePlanCitation['hearing']
}

function finalOrder(fields: Record<string, unknown>): CasePlanCitation['finalOrder'] {
  return {
    id: 'fo1',
    kind: 'hearing_upheld',
    noticeSentOn: null,
    appealDue: { due: '2027-05-13' },
    remedyDueOn: null,
    remedyResult: null,
    appealFiledOn: null,
    ...fields,
  } as unknown as CasePlanCitation['finalOrder']
}

const UNPAID = [{ row: { id: 'fine1', citationId: CITATION_ID }, dueCents: 5000 }]
const PAY = { kind: 'record_fine_payment', fineId: 'fine1' }

describe('the fine of a citation final order', () => {
  it('asks to record the payment of a default order fine', () => {
    const input = withCitation({ status: 'final_order' }, '2027-03-20', {
      finalOrder: finalOrder({
        kind: 'default_no_response',
        noticeSentOn: '2027-03-15',
        appealDue: null,
      }),
    })
    const plan = planCaseWork({ ...input, fines: UNPAID }, EVERY)
    expect(plan.now).toMatchObject({ task: 'Record the fine payment', action: PAY })
  })

  it('asks to record the payment of an upheld hearing order fine, also once an order was issued', () => {
    const input = withCitation({ status: 'final_order' }, '2027-04-20', {
      finalOrder: finalOrder({ noticeSentOn: '2027-04-15', fineCents: 20000 }),
    })
    expect(planCaseWork({ ...input, fines: UNPAID }, EVERY).now?.action).toEqual(PAY)
    const ordered = { ...input, ...planState('order_issued') }
    expect(planCaseWork({ ...ordered, fines: UNPAID }, EVERY).now?.action).toEqual(PAY)
  })

  it('moves on once the fine is paid', () => {
    const input = withCitation({ status: 'final_order' }, '2027-04-20', {
      finalOrder: finalOrder({ noticeSentOn: '2027-04-15', fineCents: 20000 }),
    })
    const paid = [{ row: { id: 'fine1', citationId: CITATION_ID }, dueCents: 0 }]
    expect(planCaseWork({ ...input, fines: paid }, EVERY).now?.action).toEqual({
      kind: 'move',
      to: 'resolved',
    })
  })
})

describe('the case work plan for a citation', () => {
  it('waits on the respondent while the response runs', () => {
    const plan = planCaseWork(withCitation({ status: 'issued' }, '2027-03-08'), EVERY)
    expect(plan.now).toMatchObject({
      key: 'citation.response',
      actor: 'respondent',
      task: 'Pay the fine or ask for a hearing',
    })
    expect(plan.due).toEqual({
      key: 'citation_response',
      label: 'Response due',
      date: '2027-03-12',
      daysLeft: 4,
    })
  })

  it('asks to schedule a requested hearing and to move a hearing whose meeting was cancelled', () => {
    const requested = { status: 'hearing_requested' }
    const action = { kind: 'schedule_citation_hearing', citationId: CITATION_ID }
    expect(planCaseWork(withCitation(requested, '2027-03-20'), EVERY).now?.action).toEqual(action)
    const cancelled = withCitation(requested, '2027-04-01', {
      hearing: hearing({ meetingStatus: 'cancelled' }),
    })
    expect(planCaseWork(cancelled, EVERY).now?.action).toEqual(action)
  })

  it('asks for the hearing notice by its due date, then waits for the meeting, then records it', () => {
    const requested = { status: 'hearing_requested' }
    const unnoticed = planCaseWork(
      withCitation(requested, '2027-04-01', { hearing: hearing({}) }),
      EVERY,
    )
    expect(unnoticed.now?.action).toEqual({
      kind: 'record_citation_hearing_notice',
      hearingId: 'h1',
    })
    expect(unnoticed.due).toMatchObject({
      key: 'citation_hearing_notice',
      label: 'Hearing notice due',
      date: '2027-04-06',
    })
    const noticed = hearing({ noticeSentOn: '2027-04-02' })
    const waiting = planCaseWork(withCitation(requested, '2027-04-05', { hearing: noticed }), EVERY)
    expect(waiting.now).toMatchObject({
      task: 'Hold the hearing at the Vellmora Code Board meeting on April 13, 2027',
      action: null,
    })
    const reached = planCaseWork(withCitation(requested, '2027-04-13', { hearing: noticed }), EVERY)
    expect(reached.now?.action).toEqual({ kind: 'record_citation_hearing', hearingId: 'h1' })
  })

  it('asks for the final order notice before anything else', () => {
    const plan = planCaseWork(
      withCitation({ status: 'final_order' }, '2027-04-14', { finalOrder: finalOrder({}) }),
      EVERY,
    )
    expect(plan.now?.action).toEqual({ kind: 'record_final_order_notice', finalOrderId: 'fo1' })
  })

  it('asks for the remedy result once the remedy date passed, and shows the court window', () => {
    const noticed = { noticeSentOn: '2027-04-15' }
    const remedied = finalOrder({ ...noticed, remedyDueOn: '2027-05-01' })
    const late = planCaseWork(
      withCitation({ status: 'final_order' }, '2027-05-02', { finalOrder: remedied }),
      EVERY,
    )
    expect(late.now?.action).toEqual({ kind: 'record_remedy_result', finalOrderId: 'fo1' })
    const open = planCaseWork(
      withCitation({ status: 'final_order' }, '2027-04-20', { finalOrder: finalOrder(noticed) }),
      EVERY,
    )
    expect(open.now?.action).toEqual({ kind: 'move', to: 'resolved' })
    expect(open.due).toMatchObject({
      key: 'citation_appeal',
      label: 'Court appeal window ends',
      date: '2027-05-13',
    })
  })

  it('shows nothing from the citation once it is paid', () => {
    const plan = planCaseWork(withCitation({ status: 'paid' }, '2027-03-10'), EVERY)
    expect(plan.now?.key.startsWith('citation.')).not.toBe(true)
  })

  it('offers a citation as a remedy only when an entry is offered', () => {
    const offered = planCaseWork(withCitation(null, '2027-03-05', { offered: true }), EVERY)
    expect(offered.remedies).toContainEqual({ kind: 'issue_citation' })
    const closed = planCaseWork(withCitation(null, '2027-03-05', { offered: false }), EVERY)
    expect(closed.remedies).not.toContainEqual({ kind: 'issue_citation' })
    const open = planCaseWork(
      withCitation({ status: 'issued' }, '2027-03-05', { offered: true }),
      EVERY,
    )
    expect(open.remedies).not.toContainEqual({ kind: 'issue_citation' })
  })

  it('changes nothing for a case with no citation input', () => {
    const input = planInput('violation_found', { findings: OPEN_FINDING })
    expect(planCaseWork({ ...input, citation: null }, EVERY)).toEqual(planCaseWork(input, EVERY))
  })
})
