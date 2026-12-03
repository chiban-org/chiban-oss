// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { PermitReviewPanelData, ReviewHearingView } from '@/features/permitReview/panelData'
import type { CivilDate } from '@/types/civilDate'

vi.mock('./permitReviewActions', () => ({
  recordCompliantReviewAction: vi.fn(),
  recordNonCompliantReviewAction: vi.fn(),
  recordConditionsSatisfiedAction: vi.fn(),
  scheduleReviewHearingAction: vi.fn(),
  recordReviewHearingNoticeAction: vi.fn(),
  recordReviewBoardResultAction: vi.fn(),
  recordRevocationDecisionAction: vi.fn(),
}))

const { PermitReviewPanel } = await import('./permitReviewPanel')

afterEach(cleanup)

const d = (s: string) => s as CivilDate

const DATA: PermitReviewPanelData = {
  applicationId: 'a1',
  period: {
    clockId: 'clock-1',
    dueOn: d('2028-03-15'),
    status: 'running',
    startEvent: 'permit_issued',
  },
  open: null,
  history: [],
  satisfied: null,
  meetings: [],
  documents: [{ id: 'doc-1', label: 'Review report' }],
  today: d('2028-02-22'),
  canRecord: true,
  canRecordBoard: true,
}

const HEARING: ReviewHearingView = {
  meetingId: 'm1',
  noticeClockId: 'notice-clock-1',
  meetingDate: d('2028-05-11'),
  meetingCancelled: false,
  noticeDueOn: d('2028-05-04'),
  noticeSentOn: null,
  boardDecidedOn: null,
  authorizesRevocation: null,
  officialAction: null,
}

function show(data: PermitReviewPanelData) {
  render(
    <CsrfProvider token="t">
      <PermitReviewPanel data={data} />
    </CsrfProvider>,
  )
}

function withOpen(hearing: ReviewHearingView | null): PermitReviewPanelData {
  return {
    ...DATA,
    period: { ...DATA.period, status: 'met' } as PermitReviewPanelData['period'],
    open: { reviewId: 'r1', reviewedOn: d('2028-02-22'), reportedOn: d('2028-02-24'), hearing },
    meetings: [
      { id: 'm1', date: d('2028-05-11') },
      { id: 'm2', date: d('2028-05-25') },
    ],
  }
}

describe('the permit review panel', () => {
  it('shows the period due date and sends the displayed period with each review', () => {
    const { container } = render(
      <CsrfProvider token="t">
        <PermitReviewPanel data={DATA} />
      </CsrfProvider>,
    )
    expect(screen.getByText(/Next review due March 15, 2028/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record a compliant review' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record the non-compliance report' })).toBeTruthy()
    const periods = [...container.querySelectorAll('input[name="expectedClockId"]')]
    expect(periods.length).toBe(3)
    expect(periods.every((i) => (i as HTMLInputElement).value === 'clock-1')).toBe(true)
  })

  it('with an open non-compliant review shows the report date and the schedule form with the meetings', () => {
    show(withOpen(null))
    expect(screen.getByText(/report delivered February 24, 2028/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Schedule the review hearing' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'May 11, 2028' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'May 25, 2028' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Record a compliant review' })).toBeNull()
  })

  it('with a scheduled hearing shows the notice due date and the notice form', () => {
    const { container } = render(
      <CsrfProvider token="t">
        <PermitReviewPanel data={withOpen(HEARING)} />
      </CsrfProvider>,
    )
    const value = (name: string) =>
      (container.querySelector(`input[name="${name}"]`) as HTMLInputElement | null)?.value
    expect(value('expectedMeetingId')).toBe('m1')
    expect(value('expectedNoticeClockId')).toBe('notice-clock-1')
    expect(screen.getByText(/Landowner notice due by May 4, 2028/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record the landowner notice' })).toBeTruthy()
    expect(screen.getByRole('button', { name: "Record the board's findings" })).toBeTruthy()
  })

  it('offers the revocation decision only when the board authorized it and the official has not acted', () => {
    show(withOpen({ ...HEARING, noticeSentOn: d('2028-05-01'), boardDecidedOn: d('2028-05-11') }))
    expect(screen.queryByRole('button', { name: "Record the official's decision" })).toBeNull()
    cleanup()
    show(
      withOpen({
        ...HEARING,
        noticeSentOn: d('2028-05-01'),
        boardDecidedOn: d('2028-05-11'),
        authorizesRevocation: true,
      }),
    )
    expect(screen.getByRole('button', { name: "Record the official's decision" })).toBeTruthy()
    cleanup()
    show(
      withOpen({
        ...HEARING,
        boardDecidedOn: d('2028-05-11'),
        authorizesRevocation: true,
        officialAction: 'not_revoked',
      }),
    )
    expect(screen.queryByRole('button', { name: "Record the official's decision" })).toBeNull()
  })

  it('after a late notice offers to move the undecided hearing to another meeting', () => {
    show(withOpen({ ...HEARING, noticeSentOn: d('2028-05-06') }))
    expect(screen.getByRole('button', { name: 'Move the hearing to another meeting' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'May 11, 2028' })).toBeNull()
    expect(screen.getByRole('option', { name: 'May 25, 2028' })).toBeTruthy()
  })

  it('offers no move once the board has recorded its findings', () => {
    show(withOpen({ ...HEARING, noticeSentOn: d('2028-05-01'), boardDecidedOn: d('2028-05-11') }))
    expect(screen.queryByRole('button', { name: 'Move the hearing to another meeting' })).toBeNull()
  })

  it('shows a cancelled hearing meeting and offers to schedule it again', () => {
    show(withOpen({ ...HEARING, meetingCancelled: true }))
    expect(screen.getByText(/The meeting for this hearing was cancelled/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Schedule the review hearing' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: "Record the board's findings" })).toBeNull()
  })

  it('with the conditions permanently satisfied shows the determination and no review form', () => {
    show({
      ...DATA,
      period: null,
      satisfied: { determinedOn: d('2028-03-01'), facts: 'The screening is permanent.' },
    })
    expect(screen.getByText(/permanently satisfied, determined March 1, 2028/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Record a compliant review' })).toBeNull()
  })

  it('offers no form to someone who cannot record', () => {
    show({ ...withOpen(HEARING), canRecord: false, canRecordBoard: false })
    expect(screen.queryByRole('button')).toBeNull()
  })
})
