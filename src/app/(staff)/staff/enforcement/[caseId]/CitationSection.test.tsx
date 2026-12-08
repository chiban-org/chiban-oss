// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { packById, withPackForTest } from '@/features/packs/registry'
import { stagedView } from '@/test/citationViews'
import { ALL_CAN, renderForm, stubDetail } from '@/test/enforcementRender'

vi.mock('../citationActions', () => ({
  citationAppealAction: vi.fn(),
  citationResponseAction: vi.fn(),
  finalOrderNoticeAction: vi.fn(),
  issueCitationAction: vi.fn(),
  remedyResultAction: vi.fn(),
  withdrawCitationAction: vi.fn(),
}))
vi.mock('../citationHearingActions', () => ({
  citationHearingNoticeAction: vi.fn(),
  recordCitationHearingAction: vi.fn(),
  scheduleCitationHearingAction: vi.fn(),
}))

const { CitationSection } = await import('./CitationSection')
const { casePanels } = await import('./casePanels')

afterEach(cleanup)

const CITATION = {
  id: 'ct1',
  number: 'CT-2027-0001',
  status: 'final_order',
  ordinanceSection: 'Vellmora Zoning Code 7.2',
  fineLabel: 'Parking in a front yard',
  fineCents: null,
  uncontestedFineCents: 5000,
  contestedMaxCents: 25000,
  responseDue: { due: '2027-03-12' },
  serviceMethod: 'personal',
  violatorAbsent: false,
  postingAttempts: null,
  deliveredToOfficialName: 'Dana Clerk',
  deliveredToOfficialOn: '2027-03-05',
  issuedOn: '2027-03-05',
}

function orderOf(fields: Record<string, unknown>) {
  return {
    id: 'fo1',
    kind: 'default_no_response',
    enteredOn: '2027-03-13',
    fineCents: null,
    remedyText: null,
    remedyDueOn: null,
    remedyResult: null,
    appealWaived: true,
    appealDue: null,
    appealFiledOn: null,
    noticeSentOn: null,
    noticeMethod: null,
    ...fields,
  }
}

function detailOf(views: { citation: Record<string, unknown>; finalOrder: unknown }[]) {
  const latest = views[views.length - 1]
  return stubDetail({
    today: '2027-03-20',
    citation: {
      offered: false,
      entries: [],
      meetings: [],
      citation: latest?.citation ?? null,
      hearing: null,
      finalOrder: latest?.finalOrder ?? null,
      citations: views.map((v) => stagedView({ ...v, hearing: null })),
      boardName: 'Vellmora Code Board',
    },
  })
}

function detailWith(order: Record<string, unknown>) {
  return detailOf([{ citation: CITATION, finalOrder: orderOf(order) }])
}

describe('the citation panel', () => {
  it('says the appeal is waived on a default order', () => {
    renderForm(<CitationSection detail={detailWith({})} can={ALL_CAN} hosted={new Set()} />)
    expect(screen.getByText('Appeal waived')).toBeTruthy()
  })

  it('still takes a timely response after a default order, to supersede it', () => {
    renderForm(<CitationSection detail={detailWith({})} can={ALL_CAN} hosted={new Set()} />)
    expect(screen.getByText('Record a payment or hearing request')).toBeTruthy()
  })

  it('takes no response once a hearing order is entered', () => {
    const order = { kind: 'hearing_upheld', appealWaived: false, appealDue: { due: '2027-05-13' } }
    renderForm(<CitationSection detail={detailWith(order)} can={ALL_CAN} hosted={new Set()} />)
    expect(screen.queryByText('Record a payment or hearing request')).toBeNull()
  })

  it('gives the court appeal window on a hearing order', () => {
    const order = {
      kind: 'hearing_upheld',
      appealWaived: false,
      appealDue: { due: '2027-05-13' },
      enteredOn: '2027-04-13',
    }
    renderForm(<CitationSection detail={detailWith(order)} can={ALL_CAN} hosted={new Set()} />)
    expect(screen.getByText('Court appeal window ends May 13, 2027')).toBeTruthy()
  })

  it('lists an earlier citation whose final order notice is unrecorded beside a newer one', () => {
    const detail = detailOf([
      { citation: CITATION, finalOrder: orderOf({}) },
      {
        citation: { ...CITATION, id: 'ct2', number: 'CT-2027-0002', status: 'issued' },
        finalOrder: null,
      },
    ])
    renderForm(<CitationSection detail={detail} can={ALL_CAN} hosted={new Set()} />)
    expect(screen.getByText(/^Citation CT-2027-0001\./)).toBeTruthy()
    expect(screen.getByText(/^Citation CT-2027-0002\./)).toBeTruthy()
    expect(screen.getByText('Record the notice of the final order')).toBeTruthy()
    expect(screen.getAllByText('Record a payment or hearing request')).toHaveLength(2)
  })

  it('collapses a closed citation to one line', () => {
    const detail = detailOf([
      {
        citation: { ...CITATION, id: 'ct0', number: 'CT-2027-0000', status: 'paid' },
        finalOrder: null,
      },
      {
        citation: { ...CITATION, id: 'ct2', number: 'CT-2027-0002', status: 'issued' },
        finalOrder: null,
      },
    ])
    renderForm(<CitationSection detail={detail} can={ALL_CAN} hosted={new Set()} />)
    expect(screen.getByText('Citation CT-2027-0000: Paid.')).toBeTruthy()
    expect(screen.getAllByText('Vellmora Zoning Code 7.2, Parking in a front yard.')).toHaveLength(
      1,
    )
  })

  it('has no citation panel under New Hampshire', () =>
    withPackForTest(packById('nh'), () => {
      const panels = casePanels({ detail: stubDetail(), can: ALL_CAN, hosted: new Set() })
      expect(panels.map((p) => p.key)).not.toContain('citations')
    }))
})
