// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { HearingView } from '@/features/hearings/views'

vi.mock('../actions', () => ({
  recordProofAction: vi.fn(),
  attestSignContinuityAction: vi.fn(),
}))
vi.mock('@/components/documents/ApplicationFileUploader', () => ({
  ApplicationFileUploader: () => null,
}))
vi.mock('@/components/notices/NoticeChecklist', () => ({ NoticeChecklist: () => null }))

const { NoticeSection } = await import('./NoticeSection')

afterEach(cleanup)

const MAILED_CHOICES = [
  'Certified mail receipt',
  'Certificate of mailing',
  'Other carrier with evidence of mailing',
  'First class mail',
  'Newspaper publication',
  'Posting',
  'Website posting',
]

const MAILED_METHODS = [
  'certified_mail',
  'certificate_of_mailing',
  'other_carrier_with_evidence',
  'first_class_mail',
  'newspaper_publication',
  'posting',
  'website_posting',
]

function showForm(extra: Record<string, unknown> = {}) {
  const view = {
    applicationId: 'a1',
    hearingId: 'h1',
    status: 'scheduled',
    checklist: [],
    itemChoices: [{ id: 'i1', label: 'Abutter notice' }],
    proofMethods: MAILED_METHODS,
    proofMethodLabels: {},
    offersAdditionalNotice: false,
    signAttestations: [],
    documentChoices: [],
    ...extra,
  } as unknown as HearingView
  render(
    <CsrfProvider token="t">
      <NoticeSection view={view} today="2027-04-01" />
    </CsrfProvider>,
  )
  fireEvent.click(screen.getByText('Record proof of notice'))
}

function proofOptions(proofMethods: string[], proofMethodLabels = {}): string[] {
  showForm({ proofMethods, proofMethodLabels })
  const select = screen.getByLabelText(/^Proof( \*)?$/)
  return within(select)
    .getAllByRole('option')
    .map((o) => o.textContent)
}

describe('the proof choices on a hearing', () => {
  it('offers only the methods the view lists, in their old order', () => {
    expect(proofOptions(MAILED_METHODS)).toEqual(MAILED_CHOICES)
  })

  it('adds sign posting last when the view offers it', () => {
    expect(proofOptions([...MAILED_METHODS, 'sign_posting'])).toEqual([
      ...MAILED_CHOICES,
      'Sign posting',
    ])
  })

  it('names a method by the label the notice rule gives it', () => {
    expect(
      proofOptions(['first_class_mail', 'certificate_of_mailing'], {
        certificate_of_mailing: 'Certificate of mailing signed by the commission secretary',
      }),
    ).toEqual(['First class mail', 'Certificate of mailing signed by the commission secretary'])
  })
})

describe('the additional notice choice', () => {
  const LABEL = 'An additional notice: keep the proof already recorded'

  it('is offered only when the notice has a window', () => {
    showForm()
    expect(screen.queryByLabelText(LABEL)).toBeNull()
    cleanup()
    showForm({ offersAdditionalNotice: true })
    expect(screen.getByLabelText(LABEL)).toBeTruthy()
  })
})
