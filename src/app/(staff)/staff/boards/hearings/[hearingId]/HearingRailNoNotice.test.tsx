// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { HearingView } from '@/features/hearings/views'

vi.mock('../actions', () => ({
  continueHearingAction: vi.fn(),
  markProperlyNoticedAction: vi.fn(),
  markHeldAction: vi.fn(),
}))

const { HearingRail } = await import('./HearingRail')

afterEach(cleanup)

function show(properlyNoticed: boolean) {
  const view = {
    hearingId: 'h1',
    applicationId: 'a1',
    meetingId: 'm1',
    status: 'scheduled',
    checklist: [],
    properlyNoticed,
    noticedOn: null,
    otherMeetings: [],
    continuedFrom: null,
    continuedTo: null,
    announcedDetails: null,
    noticeRequired: false,
    defaultHeldOn: '2027-04-15',
    boardName: 'Zoning Board',
    meetingText: 'April 15, 2027',
    typeLabel: 'Variance',
    applicationNumber: 'VAR-2027-0001',
    members: [{ applicationId: 'a1', label: 'Variance VAR-2027-0001' }],
  } as unknown as HearingView
  render(
    <CsrfProvider token="t">
      <HearingRail view={view} today="2027-04-01" />
    </CsrfProvider>,
  )
}

describe('a hearing with no notice items', () => {
  it('offers marking it properly noticed when no notice requirement applies', () => {
    show(true)
    expect(screen.getByRole('button', { name: 'Mark properly noticed' })).toBeTruthy()
  })

  it('still asks for proof when the empty set is not known to need no notice', () => {
    show(false)
    expect(screen.queryByRole('button', { name: 'Mark properly noticed' })).toBeNull()
    expect(screen.getByText('Record proof of notice')).toBeTruthy()
  })
})
