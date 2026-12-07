// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { ApplicationStage } from '@/features/applications/applicationStage'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import type { BoardPanelData } from '@/features/boards/panelData'

vi.mock('../../boards/actions', () => ({
  terminateUnpaidAction: vi.fn(),
  addApplicantParcelAction: vi.fn(),
}))
vi.mock('./boardForms', () => ({
  MeetingForm: () => <p>Two step meeting form</p>,
  ScheduleHearingForm: () => <p>Single step hearing form</p>,
  VoteFormBody: () => <p>Two step vote form</p>,
  BoardRegionalForm: () => null,
}))
vi.mock('./receiptSection', () => ({ ReceiptSection: () => null }))
vi.mock('./boardPanelSections', async (original) => ({
  ...(await original<typeof import('./boardPanelSections')>()),
  DeterminationSection: () => null,
  ListSection: () => null,
}))
vi.mock('./buildingActions', () => ({}))

const { BoardPanel } = await import('./boardPanel')
const { CostSection } = await import('./boardPanelSections')
const { showsExercise } = await import('./boardDecisionSection')
const { regionalImpactEditable } = await import('./buildingForms')

afterEach(cleanup)

const FILED: ApplicationStage = {
  category: 'intake',
  draft: false,
  entered: null,
  suspended: false,
}
const HEARD: ApplicationStage = { category: 'open', draft: false, entered: null, suspended: false }
const GRANTED: ApplicationStage = {
  category: 'decided',
  draft: false,
  entered: null,
  suspended: false,
}

function board(state: string, stage: ApplicationStage, extra: object = {}): BoardPanelData {
  return {
    applicationId: 'a1',
    boardKind: 'land_board',
    acceptance: 'staff',
    boardName: 'Land Board',
    missingBoard: null,
    state,
    stage,
    canRecord: true,
    acceptanceText: null,
    acceptanceMeetingId: null,
    acceptanceDate: null,
    hasFilingLead: true,
    today: '2027-01-20',
    receipt: null,
    notice: { mailings: 3, dueCents: 9000 },
    certification: { offered: false, history: [] },
    hasExercise: false,
    ...extra,
  } as unknown as BoardPanelData
}

describe('the board panel on a lifecycle whose states are not named as core states', () => {
  it('reads a filed case by its stage, not its state key', () => {
    render(
      <CsrfProvider token="t">
        <BoardPanel data={board('lodged', FILED)} hearings={[]} />
      </CsrfProvider>,
    )
    expect(
      screen.getByText(
        'Staff accept this application by marking it complete. The hearing is scheduled after that.',
      ),
    ).toBeTruthy()
  })

  it('offers to end a filed or heard case for unpaid notice costs', () => {
    for (const [state, stage] of [
      ['lodged', FILED],
      ['in_hearing', HEARD],
    ] as const) {
      render(
        <CsrfProvider token="t">
          <CostSection data={board(state, stage)} />
        </CsrfProvider>,
      )
      expect(screen.getByText('End this application for unpaid notice costs')).toBeTruthy()
      cleanup()
    }
  })

  it('offers final approval on a granted case awaiting it', () => {
    expect(
      showsExercise(board('granted', GRANTED, { hasExercise: true, exerciseText: null })),
    ).toBe(true)
  })

  it('keeps the regional impact determination editable on a filed case', () => {
    const view = {
      state: 'lodged',
      stage: FILED,
      regionalImpact: { applies: true },
      permissions: { canDetermineRegionalImpact: true },
    } as unknown as StaffApplicationView
    expect(regionalImpactEditable(view)).toBe(true)
  })
})
