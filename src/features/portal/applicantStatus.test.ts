import { describe, expect, it } from 'vitest'
import type { ApplicationStage } from '@/features/applications/applicationStage'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import {
  type ApplicantStatusInput,
  applicantStatus,
  missingNow,
} from '@/features/portal/applicantStatus'
import type { CivilDate } from '@/types/civilDate'

function stageOf(
  category: StateCategory,
  entered: MovePurpose | null = null,
  draft = false,
): ApplicationStage {
  return { category, draft, entered, suspended: false }
}

const DRAFT = stageOf('intake', null, true)

function input(overrides: Partial<ApplicantStatusInput>): ApplicantStatusInput {
  return {
    stage: stageOf('intake'),
    board: false,
    dueCents: 0,
    missingDocuments: [],
    decisionDue: null,
    decisionLate: false,
    canRequestInspection: false,
    ...overrides,
  }
}

describe('applicantStatus', () => {
  it('asks a draft for its missing documents first, then for the submit', () => {
    const missing = applicantStatus(input({ stage: DRAFT, missingDocuments: ['Plot plan'] }))
    expect(missing.sentence).toBe('Not sent to the town yet.')
    expect(missing.now).toEqual({
      task: 'Add the missing documents',
      note: 'Still needed before you submit: Plot plan.',
      action: 'documents',
    })
    expect(applicantStatus(input({ stage: DRAFT })).now).toEqual({
      task: 'Check your answers and submit',
      note: null,
      action: 'submit',
    })
  })

  it('names the fee due on an approved permit as the one thing to do', () => {
    const status = applicantStatus(input({ stage: stageOf('decided'), dueCents: 71000 }))
    expect(status.sentence).toBe('Approved. Pay $710.00 to have the permit issued.')
    expect(status.now).toEqual({ task: 'Pay $710.00', note: null, action: 'pay' })
  })

  it('says who is waiting and states a decision date only when a clock sets one', () => {
    expect(applicantStatus(input({ stage: stageOf('open') })).sentence).toBe(
      'Waiting on the town to review it.',
    )
    const dated = applicantStatus(
      input({ stage: stageOf('intake'), decisionDue: '2026-12-01' as CivilDate }),
    )
    expect(dated.sentence).toBe(
      "Waiting on the town to review it. The town's decision is due December 1, 2026.",
    )
    expect(dated.now).toBeNull()
  })

  it('speaks of the board for a board application', () => {
    expect(applicantStatus(input({ stage: stageOf('open'), board: true })).sentence).toBe(
      'Waiting on the board. Hearing and decision dates appear below once they are set.',
    )
    expect(applicantStatus(input({ stage: stageOf('decided'), board: true })).sentence).toBe(
      'Approved by the board.',
    )
  })

  it('offers an inspection request on an issued permit that has inspections', () => {
    const status = applicantStatus(input({ stage: stageOf('active'), canRequestInspection: true }))
    expect(status.sentence).toBe('Issued. Request an inspection when the work is ready for one.')
    expect(status.now?.action).toBe('inspect')
  })

  it('shows Pay on a denied record only when a balance is still owed, and says why', () => {
    expect(applicantStatus(input({ stage: stageOf('closed_denied') }))).toEqual({
      sentence: 'Denied.',
      now: null,
    })
    const owed = applicantStatus(input({ stage: stageOf('closed_denied'), dueCents: 5000 }))
    expect(owed.sentence).toBe('Denied. $50.00 in fees charged before the decision is still owed.')
    expect(owed.now?.action).toBe('pay')
  })

  it('reads a withdrawn record as its outcome only', () => {
    expect(applicantStatus(input({ stage: stageOf('closed_other', 'withdraw') }))).toEqual({
      sentence: 'Withdrawn.',
      now: null,
    })
  })

  it('asks for a document still missing after the application was sent', () => {
    const status = applicantStatus(
      input({ stage: stageOf('open'), missingDocuments: ['State septic approval'] }),
    )
    expect(status.now).toEqual({
      task: 'Add the missing documents',
      note: 'Still needed: State septic approval.',
      action: 'documents',
    })
  })
})

describe('missingNow', () => {
  const rows = [
    { label: 'Plot plan', stage: 'to_file', status: 'missing', open: true },
    { label: 'Septic approval', stage: 'before_issue', status: 'missing', open: true },
    { label: 'Deed', stage: 'to_file', status: 'provided', open: true },
  ] as const

  it('asks a draft only for what must come with the filing', () => {
    expect(missingNow(rows, DRAFT)).toEqual(['Plot plan'])
  })

  it('asks an approved permit for what must come before it is issued', () => {
    expect(missingNow(rows, stageOf('decided'))).toEqual(['Septic approval'])
  })
})

describe('a fee paid at the town office', () => {
  const office = { payAtOffice: 'Fernhollow Permit Office', dueCents: 4500 }

  it('says where to pay and offers no online payment step', () => {
    const status = applicantStatus(input(office))
    expect(status.sentence).toBe(
      'Submitted. A fee of $45.00 is due. Pay it at the Fernhollow Permit Office.',
    )
    expect(status.now).toBeNull()
  })

  it('names the office for an approved office permit', () => {
    expect(applicantStatus(input({ ...office, stage: stageOf('decided') })).sentence).toBe(
      'Approved. Pay $45.00 at the Fernhollow Permit Office to have the permit issued.',
    )
  })

  it('still asks for missing documents', () => {
    const status = applicantStatus(input({ ...office, missingDocuments: ['Plot plan'] }))
    expect(status.now?.action).toBe('documents')
  })
})
