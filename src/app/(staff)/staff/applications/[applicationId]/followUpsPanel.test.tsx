// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { FollowUpsPanelData } from '@/features/followUps/panelData'
import type { CivilDate } from '@/types/civilDate'

vi.mock('./followUpActions', () => ({
  recordFollowUpFilingAction: vi.fn(),
  recordRestrictionAmendmentAction: vi.fn(),
  recordCertificateReleaseAction: vi.fn(),
  refundRestrictionFeesAction: vi.fn(),
}))

const { FollowUpsPanel } = await import('./followUpsPanel')

afterEach(cleanup)

const DATA: FollowUpsPanelData = {
  applicationId: 'a1',
  items: [
    {
      clockId: 'c1',
      kind: 'restriction_certificate',
      label: 'File the land use restriction certificate',
      citation: { label: 'Vellmora Land Act 9', url: 'https://laws.example/vellmora/land-act' },
      dueOn: '2027-06-02' as CivilDate,
      status: 'running',
      filing: null,
    },
  ],
  releaseExpected: false,
  mayAmend: false,
  mayRelease: false,
  conditions: ['Buffer of 25 feet along the north line.'],
  refund: null,
  canRecord: true,
  canRefund: false,
  documents: [{ id: 'd1', label: 'Recorded certificate' }],
  today: '2027-05-20' as CivilDate,
}

function show(data: FollowUpsPanelData) {
  render(
    <CsrfProvider token="t">
      <FollowUpsPanel data={data} />
    </CsrfProvider>,
  )
}

describe('the follow-ups panel', () => {
  it('shows each follow-up with its due date and citation, and the conditions in effect', () => {
    show(DATA)
    expect(screen.getByText(/File the land use restriction certificate/)).toBeTruthy()
    expect(screen.getByText(/June 2, 2027/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Vellmora Land Act 9' })).toBeTruthy()
    expect(screen.getByText('Buffer of 25 feet along the north line.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record the filing' })).toBeTruthy()
  })

  it('asks for the release only when a new certificate replaces an earlier one', () => {
    show(DATA)
    expect(screen.queryByLabelText(/^Release reference/)).toBeNull()
    cleanup()
    show({ ...DATA, releaseExpected: true })
    expect(screen.getByLabelText(/^Release reference/)).toBeTruthy()
    expect(screen.getByLabelText(/^Date the release was filed/)).toBeTruthy()
  })

  it('offers no form to someone who cannot record', () => {
    show({ ...DATA, canRecord: false, mayAmend: true })
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows a recorded filing and offers the amendment once the certificate is filed', () => {
    show({
      ...DATA,
      mayAmend: true,
      items: [
        {
          ...(DATA.items[0] as FollowUpsPanelData['items'][number]),
          status: 'met',
          filing: {
            filedOn: '2027-05-20' as CivilDate,
            reference: 'Book 412 page 88',
            release: null,
            released: null,
          },
        },
      ],
    })
    expect(screen.getByText(/Filed May 20, 2027, Book 412 page 88/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Record the filing' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Record the amended restriction' })).toBeTruthy()
  })

  it('offers an outright release of the filed certificate and shows one recorded', () => {
    const filed = {
      ...(DATA.items[0] as FollowUpsPanelData['items'][number]),
      status: 'met',
      filing: {
        filedOn: '2027-05-20' as CivilDate,
        reference: 'Book 412 page 88',
        release: null,
        released: null,
      },
    }
    show({ ...DATA, mayRelease: true, items: [filed] })
    expect(
      screen.getByRole('button', { name: 'Record the release of the certificate' }),
    ).toBeTruthy()
    cleanup()
    show({
      ...DATA,
      items: [
        {
          ...filed,
          filing: {
            ...filed.filing,
            released: { filedOn: '2027-09-20' as CivilDate, reference: 'Book 431 page 2' },
          },
        },
      ],
    })
    expect(screen.getByText(/Released September 20, 2027, Book 431 page 2\./)).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Record the release of the certificate' }),
    ).toBeNull()
  })

  it("prompts the clerk's fee refund with its citation and a link to the fees", () => {
    show({
      ...DATA,
      items: [],
      refund: {
        cents: 5650,
        lines: [{ feeCode: 'clerk_filing', label: 'Clerk filing', paidCents: 5650 }],
        citation: {
          label: 'Vellmora Land Act 9(2)',
          url: 'https://laws.example/vellmora/land-act',
        },
      },
    })
    expect(screen.getByText(/Refund the clerk's fee: \$56\.50/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Vellmora Land Act 9(2)' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Refund it from fees and payments' })).toBeNull()
    expect(screen.getByText(/Someone who can refund payments refunds it here/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: "Refund the clerk's fee" })).toBeNull()
  })

  it('offers the clerk-line refund to someone who can refund payments', () => {
    show({
      ...DATA,
      items: [],
      canRefund: true,
      refund: {
        cents: 5000,
        lines: [{ feeCode: 'clerk_filing', label: 'Clerk filing', paidCents: 5000 }],
        citation: {
          label: 'Vellmora Land Act 9(2)',
          url: 'https://laws.example/vellmora/land-act',
        },
      },
    })
    expect(screen.getByRole('button', { name: "Refund the clerk's fee" })).toBeTruthy()
  })
})
