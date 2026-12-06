// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { BoardPanelData } from '@/features/boards/panelData'
import { stageOfKey } from '@/test/stageOfKey'

vi.mock('../../boards/actions', () => ({}))
vi.mock('./boardPanelSections', () => ({
  CostSection: () => null,
  DeterminationSection: () => null,
  ListSection: () => null,
}))
vi.mock('./boardDecisionSection', () => ({ DecisionSection: () => null }))
vi.mock('./boardForms', () => ({
  MeetingForm: () => <p>Two step meeting form</p>,
  ScheduleHearingForm: () => <p>Single step hearing form</p>,
  VoteFormBody: () => <p>Two step vote form</p>,
}))
vi.mock('./receiptSection', () => ({ ReceiptSection: () => null }))

const { BoardPanel } = await import('./boardPanel')

afterEach(cleanup)

function staffAccepted(state: string): BoardPanelData {
  return {
    applicationId: 'a1',
    boardKind: 'land_board',
    acceptance: 'staff',
    boardName: 'Land Board',
    missingBoard: null,
    state,
    stage: stageOfKey(state),
    canRecord: true,
    acceptanceText: null,
    acceptanceMeetingId: null,
    acceptanceDate: null,
    hasFilingLead: false,
    today: '2027-01-20',
    receipt: null,
  } as unknown as BoardPanelData
}

function show(data: BoardPanelData, hearings: string[] = []) {
  render(
    <CsrfProvider token="t">
      <BoardPanel data={data} hearings={hearings} />
    </CsrfProvider>,
  )
}

describe('the board panel on an application staff accept as complete', () => {
  it('points to the completeness step and offers no meeting, hearing or vote form while filed', () => {
    show(staffAccepted('submitted'))
    expect(
      screen.getByText(
        'Staff accept this application by marking it complete. The hearing is scheduled after that.',
      ),
    ).toBeTruthy()
    expect(screen.queryByText('Two step meeting form')).toBeNull()
    expect(screen.queryByText('Single step hearing form')).toBeNull()
    expect(screen.queryByText('Two step vote form')).toBeNull()
  })

  it('lists the hearing state once accepted', () => {
    show(staffAccepted('under_review'))
    expect(screen.getByText('No hearing is scheduled.')).toBeTruthy()
    expect(screen.queryByText('Single step hearing form')).toBeNull()
  })
})
