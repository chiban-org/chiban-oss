// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { LegislativeHearingLine } from '@/features/hearings/legislativeHearingLines'
import type { CouncilHearingNotices } from '@/features/hearings/legislativeHearingNotices'

vi.mock('./legislativeHearingActions', () => ({
  scheduleCouncilHearingAction: vi.fn(),
  moveCouncilHearingAction: vi.fn(),
  markCouncilHearingHeldAction: vi.fn(),
}))
vi.mock('@/app/(staff)/staff/boards/hearings/actions', () => ({
  recordProofAction: vi.fn(),
  attestSignContinuityAction: vi.fn(),
}))
vi.mock('@/components/documents/ApplicationFileUploader', () => ({
  ApplicationFileUploader: () => null,
}))

const { LegislativeHearingSection } = await import('./legislativeHearingSection')

afterEach(cleanup)

const SCHEDULED: LegislativeHearingLine = {
  id: 'c1',
  hearingOn: '2027-05-06',
  startsAt: '18:30',
  location: 'Council Chamber',
  text: 'Council hearing May 6, 2027, scheduled',
  scheduled: true,
}

const NOTICES: CouncilHearingNotices = {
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
}

function show(props: {
  hearings?: LegislativeHearingLine[]
  notices?: CouncilHearingNotices[]
  offersHearing?: boolean
}) {
  render(
    <CsrfProvider token="t">
      <LegislativeHearingSection
        applicationId="a1"
        hearings={props.hearings ?? []}
        notices={props.notices ?? []}
        canRecord
        offersHearing={props.offersHearing ?? false}
        today="2027-05-06"
      />
    </CsrfProvider>,
  )
}

describe('the council hearing section', () => {
  it('offers the move and held forms for a scheduled hearing, prefilled with its time and place', () => {
    show({ hearings: [SCHEDULED] })
    expect(screen.getByText('Council hearing May 6, 2027, scheduled')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Move the council hearing' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record the council hearing as held' })).toBeTruthy()
    expect(
      screen.getByLabelText<HTMLInputElement>(/^New start time of the council hearing/).value,
    ).toBe('18:30')
    expect(screen.getByLabelText<HTMLInputElement>(/^New place of the council hearing/).value).toBe(
      'Council Chamber',
    )
    expect(screen.queryByRole('button', { name: 'Set the council hearing' })).toBeNull()
  })

  it('lists the council hearing notices with the proof form while it is scheduled', () => {
    show({ hearings: [SCHEDULED], notices: [NOTICES] })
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
    show({ offersHearing: true })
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
