import { describe, expect, it } from 'vitest'
import type { ApplicationStage } from '@/features/applications/applicationStage'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { homeGroup, homeNextStep } from '@/features/portal/homeGroups'

function stageOf(
  category: StateCategory,
  entered: MovePurpose | null = null,
  draft = false,
): ApplicationStage {
  return { category, draft, entered, suspended: false }
}

const DRAFT = stageOf('intake', null, true)
const SUSPENDED: ApplicationStage = { ...stageOf('active'), suspended: true }

const base = {
  dueCents: 0,
  failedInspection: false,
  missingDocuments: [] as string[],
  board: false,
  payAtOffice: null,
}

describe('homeGroup', () => {
  it('puts drafts, fees due and failed inspections under Needs you', () => {
    expect(homeGroup({ ...base, stage: DRAFT })).toBe('needs_you')
    expect(homeGroup({ ...base, stage: stageOf('decided'), dueCents: 100 })).toBe('needs_you')
    expect(homeGroup({ ...base, stage: stageOf('active'), failedInspection: true })).toBe(
      'needs_you',
    )
  })

  it('keeps open work in progress and endings finished, unless money is still owed', () => {
    expect(homeGroup({ ...base, stage: stageOf('open') })).toBe('in_progress')
    expect(homeGroup({ ...base, stage: SUSPENDED })).toBe('in_progress')
    expect(homeGroup({ ...base, stage: stageOf('closed_other', 'withdraw') })).toBe('finished')
    expect(homeGroup({ ...base, stage: stageOf('closed_denied'), dueCents: 500 })).toBe('needs_you')
  })
})

describe('a missing document the applicant owes', () => {
  it('puts a paid, approved application under Needs you and names the document', () => {
    const facts = {
      ...base,
      stage: stageOf('decided'),
      missingDocuments: ['State septic approval'],
    }
    expect(homeGroup(facts)).toBe('needs_you')
    expect(homeNextStep(facts)).toBe('Add State septic approval.')
  })
})

describe('homeNextStep', () => {
  it('names the one next step in a line', () => {
    expect(homeNextStep({ ...base, stage: DRAFT })).toBe('Finish the form and submit it.')
    expect(homeNextStep({ ...base, stage: stageOf('decided'), dueCents: 71000 })).toBe(
      'Pay $710.00.',
    )
    expect(homeNextStep({ ...base, stage: stageOf('active'), failedInspection: true })).toBe(
      'An inspection failed. Request a reinspection when the work is fixed.',
    )
    expect(homeNextStep({ ...base, stage: stageOf('intake') })).toBe('Waiting on the town.')
    expect(homeNextStep({ ...base, stage: stageOf('closed_approved') })).toBe('Complete.')
  })
})

describe('a board decision', () => {
  it('reads as approved by the board, and an office decision keeps its own sentence', () => {
    expect(homeNextStep({ ...base, stage: stageOf('decided'), board: true })).toBe(
      'Approved by the board.',
    )
    expect(homeNextStep({ ...base, stage: stageOf('decided') })).toBe(
      'Approved. Waiting for the permit to be issued.',
    )
  })
})

describe('a fee with no online payment', () => {
  it('says to pay at the town office', () => {
    const facts = {
      ...base,
      stage: stageOf('decided'),
      dueCents: 71000,
      payAtOffice: 'Fernhollow Permit Office',
    }
    expect(homeNextStep(facts)).toBe('Pay $710.00 at the Fernhollow Permit Office.')
  })
})
