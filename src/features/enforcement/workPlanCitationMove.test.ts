import { describe, expect, it } from 'vitest'
import type { CasePlanCitation } from '@/features/citations/citationPlan'
import { EVERY_CASE_ABILITY } from '@/features/enforcement/caseNextStep'
import { planCaseWork } from '@/features/enforcement/workPlan'
import { OPEN_FINDING, planInput } from '@/test/casePlan'
import { stagedView } from '@/test/citationViews'
import type { CivilDate } from '@/types/civilDate'

const EVERY = { abilities: EVERY_CASE_ABILITY, responsible: 'Sam Clerk' }

function lateNoticed(today: string) {
  const citation = {
    id: 'ct1',
    number: 'CT-2027-0001',
    status: 'hearing_requested',
    responseDue: { due: '2027-03-12' },
  } as unknown as NonNullable<CasePlanCitation['citation']>
  const hearing = {
    id: 'h1',
    status: 'scheduled',
    noticeSentOn: '2027-04-08',
    noticeDue: { due: '2027-04-06' },
    meetingDate: '2027-04-13',
    meetingStatus: 'scheduled',
  } as unknown as NonNullable<CasePlanCitation['hearing']>
  return planInput('violation_found', {
    today: today as CivilDate,
    findings: OPEN_FINDING,
    citation: {
      offered: false,
      entries: [],
      meetings: [],
      citation,
      hearing,
      finalOrder: null,
      citations: [stagedView({ citation, hearing, finalOrder: null })],
      boardName: 'Vellmora Code Board',
    },
  })
}

describe('a citation hearing noticed late', () => {
  it('asks to move the hearing to a later meeting', () => {
    for (const today of ['2027-04-09', '2027-04-13']) {
      expect(planCaseWork(lateNoticed(today), EVERY).now).toMatchObject({
        key: 'citation.move',
        task: 'Move the hearing to a later meeting, because the notice went out late',
        action: { kind: 'schedule_citation_hearing', citationId: 'ct1' },
      })
    }
  })
})
