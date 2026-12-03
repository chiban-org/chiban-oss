// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { MapAmendmentPanelData } from '@/features/mapAmendments/panelView'
import type { CivilDate } from '@/types/civilDate'

vi.mock('./mapAmendmentCouncilActions', () => ({
  recordTransmittalAction: vi.fn(),
  scheduleCouncilHearingAction: vi.fn(),
  moveCouncilHearingAction: vi.fn(),
  markCouncilHearingHeldAction: vi.fn(),
  recordLegislativeActionAction: vi.fn(),
}))
vi.mock('./mapAmendmentActions', () => ({
  recordRecommendationAction: vi.fn(),
  recordPropertyLocationAction: vi.fn(),
  forwardWithoutRecommendationAction: vi.fn(),
}))

vi.mock('./mapAmendmentReviewActions', () => ({ recordReviewRequestAction: vi.fn() }))
vi.mock('./mapAmendmentCourtActions', () => ({ recordCourtRulingAction: vi.fn() }))
vi.mock('@/app/(staff)/staff/boards/hearings/actions', () => ({
  recordProofAction: vi.fn(),
  attestSignContinuityAction: vi.fn(),
}))
vi.mock('@/components/documents/ApplicationFileUploader', () => ({
  ApplicationFileUploader: () => null,
}))

const { MapAmendmentPanel } = await import('./mapAmendmentPanel')

afterEach(cleanup)

const DATA: MapAmendmentPanelData = {
  applicationId: 'a1',
  canRecord: true,
  recommendationText: null,
  offersRecommendation: true,
  offersForward: false,
  hearings: [{ id: 'h1', text: 'Hearing held March 10, 2027' }],
  meetings: [],
  today: '2027-03-10' as CivilDate,
  council: {
    transmittalText: null,
    offersTransmittal: false,
    offersHearing: false,
    hearings: [],
    actionText: null,
    offersAction: false,
    lateVoteBy: null,
  },
  councilNotices: [],
  legislativeWait: null,
  locationText: null,
  review: { text: null, offersRequest: false, awaitingRequest: false },
  court: { petitions: [], documents: [] },
}

function show(data: MapAmendmentPanelData) {
  render(
    <CsrfProvider token="t">
      <MapAmendmentPanel data={data} />
    </CsrfProvider>,
  )
}

describe('the map amendment panel', () => {
  it('offers the court ruling for each pending petition and names the outcomes', () => {
    show({
      ...DATA,
      offersRecommendation: false,
      court: {
        petitions: [{ id: 'p1', text: 'Court petition filed June 10, 2027' }],
        documents: [{ id: 'd1', label: 'Circuit Court order' }],
      },
    })
    expect(screen.getByText('Court petition filed June 10, 2027')).toBeTruthy()
    expect(screen.getByRole('button', { name: "Record the court's ruling" })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Remanded' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Circuit Court order' })).toBeTruthy()
  })

  it('offers no court ruling without a pending petition', () => {
    show({ ...DATA, offersRecommendation: false })
    expect(screen.queryByRole('button', { name: "Record the court's ruling" })).toBeNull()
  })

  it('offers the recommendation form while the commission has not recommended', () => {
    show(DATA)
    expect(screen.getByText('The commission has not made its recommendation.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record the recommendation' })).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Send forward without a recommendation' }),
    ).toBeNull()
  })

  it('offers the forward once the commission time has run out', () => {
    show({ ...DATA, offersRecommendation: false, offersForward: true })
    expect(
      screen.getByRole('button', { name: 'Send forward without a recommendation' }),
    ).toBeTruthy()
  })

  it('shows only the result to someone who cannot record', () => {
    show({
      ...DATA,
      canRecord: false,
      recommendationText: 'The commission tied on March 10, 2027.',
    })
    expect(screen.getByText('The commission tied on March 10, 2027.')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('No property location is recorded for the notices yet.')).toBeTruthy()
  })

  it('offers the transmittal, then the council hearing, then its move and held forms', () => {
    show({
      ...DATA,
      offersRecommendation: false,
      council: { ...DATA.council, offersTransmittal: true },
    })
    expect(screen.getByRole('button', { name: 'Record the transmittal' })).toBeTruthy()
    cleanup()
    show({
      ...DATA,
      offersRecommendation: false,
      council: {
        transmittalText: 'Sent to the legislative body on March 20, 2027.',
        offersTransmittal: false,
        offersHearing: false,
        actionText: null,
        offersAction: true,
        lateVoteBy: null,
        hearings: [
          {
            id: 'c1',
            hearingOn: '2027-05-06',
            startsAt: '18:30',
            location: 'Council Chamber',
            text: 'Council hearing May 6, 2027, scheduled',
            scheduled: true,
          },
        ],
      },
    })
    expect(screen.getByText('Council hearing May 6, 2027, scheduled')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Move the council hearing' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record the council hearing as held' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record the legislative action' })).toBeTruthy()
    expect(
      screen.getByLabelText<HTMLInputElement>(/^New start time of the council hearing/).value,
    ).toBe('18:30')
    expect(screen.getByLabelText<HTMLInputElement>(/^New place of the council hearing/).value).toBe(
      'Council Chamber',
    )
  })

  it('offers the review request while the recommendation can still be sent to the legislative body', () => {
    show({
      ...DATA,
      offersRecommendation: false,
      review: {
        text: 'The recommendation becomes final unless review by the legislative body is asked for by May 25, 2027.',
        offersRequest: true,
        awaitingRequest: true,
      },
    })
    expect(
      screen.getByText(
        'The recommendation becomes final unless review by the legislative body is asked for by May 25, 2027.',
      ),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record the review request' })).toBeTruthy()
    expect(screen.getByLabelText(/Asked for by/)).toBeTruthy()
  })

  it('offers a council vote on or before the last day once the outcome has fired', () => {
    show({
      ...DATA,
      offersRecommendation: false,
      council: { ...DATA.council, lateVoteBy: '2027-06-08' },
    })
    expect(screen.getByText('Record a council vote taken on or before June 8, 2027')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record the legislative action' })).toBeTruthy()
  })

  it('lists the council hearing notices with the proof form while it is scheduled', () => {
    show({
      ...DATA,
      offersRecommendation: false,
      councilNotices: [
        {
          legislativeHearingId: 'c1',
          title: 'Notices for the council hearing on May 6, 2027',
          scheduled: true,
          work: {
            applicationId: 'a1',
            checklist: [
              {
                itemId: 'i1',
                channel: 'Sign on the property',
                recipientName: null,
                recipientAddress: null,
                dueOn: 'April 22, 2027',
                proof: null,
                state: 'missing',
              },
            ],
            properlyNoticed: false,
            noticesNotRequired: false,
            itemChoices: [{ id: 'i1', label: 'Sign on the property' }],
            proofMethods: ['sign_posting'],
            proofMethodLabels: {},
            offersAdditionalNotice: false,
            signAttestations: [],
            documentChoices: [{ id: 'd1', label: 'Sign photo' }],
          },
        },
      ],
    })
    expect(
      screen.getByRole('heading', { name: 'Notices for the council hearing on May 6, 2027' }),
    ).toBeTruthy()
    expect(screen.getByText('Record proof of notice')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record proof' })).toBeTruthy()
    expect(
      screen.getByRole('link', { name: /Print the notice letters/ }).getAttribute('href'),
    ).toBe('/staff/applications/a1/council-hearings/c1/letters')
  })

  it('asks for the time and place when staff set the council hearing', () => {
    show({ ...DATA, council: { ...DATA.council, offersHearing: true } })
    expect(screen.getByLabelText(/^Start time of the council hearing/).getAttribute('type')).toBe(
      'time',
    )
    expect(
      screen.getByLabelText(/^Start time of the council hearing/).hasAttribute('required'),
    ).toBe(true)
    expect(screen.getByLabelText(/^Place of the council hearing/).hasAttribute('required')).toBe(
      true,
    )
  })
})
