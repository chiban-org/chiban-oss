// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import { setActivePackForTest } from '@/features/packs/registry'
import { XX_APPEAL_CASES } from '@/test/packs/xx/appealLifecycles'

vi.mock('./buildingActions', () => ({
  recordAppealAction: vi.fn(),
  resolveAppealAction: vi.fn(),
}))

const { AppealsPanel } = await import('./appealsPanel')

afterEach(() => {
  cleanup()
  setActivePackForTest(null)
})

const ZONING = { key: 'xx.zoning', label: 'Zoning appeal', asksNoticeReceipt: false }
const CODE = { key: 'xx.code', label: 'Building code appeal', asksNoticeReceipt: true }

function view(overrides: Record<string, unknown>): StaffApplicationView {
  return {
    id: 'a1',
    state: 'issued',
    today: '2027-03-20',
    appeals: [],
    acceptsAppeal: true,
    appealRoutes: [ZONING],
    permissions: { canIssue: true, canRecordAppeal: true },
    ...overrides,
  } as unknown as StaffApplicationView
}

function show(v: StaffApplicationView) {
  render(
    <CsrfProvider token="t">
      <AppealsPanel view={v} graph={[]} />
    </CsrfProvider>,
  )
}

describe('the Record an appeal form', () => {
  it('shows on a permit suspended under a hold when an appeal is accepted', () => {
    show(view({ state: 'suspended' }))
    expect(screen.getByText('Record an appeal')).toBeTruthy()
  })

  it('is absent when an appeal would not be accepted', () => {
    show(view({ acceptsAppeal: false }))
    expect(screen.queryByText('Record an appeal')).toBeNull()
  })

  it('asks neither the route nor the notice date when one route serves without a receipt', () => {
    show(view({}))
    expect(screen.queryByLabelText('Appeal')).toBeNull()
    expect(screen.queryByLabelText('Date notice received')).toBeNull()
  })

  it('asks which route when more than one serves, and the notice date when one counts from it', () => {
    show(view({ appealRoutes: [ZONING, CODE] }))
    const select = screen.getByLabelText<HTMLSelectElement>('Appeal')
    expect([...select.options].map((o) => [o.value, o.text])).toEqual([
      ['xx.zoning', 'Zoning appeal'],
      ['xx.code', 'Building code appeal'],
    ])
    expect(screen.getByLabelText('Date notice received')).toBeTruthy()
  })
})

function caseAppeal(
  state: string,
  stateCategory: string,
  resolution: { resolvedOn: string; outcome: string } | null = null,
) {
  return {
    id: 'p1',
    filedOn: '2027-03-01',
    appellantName: 'Abutter',
    resolvedOn: resolution?.resolvedOn ?? null,
    outcome: resolution?.outcome ?? null,
    lifecycleKey: 'xx.board_appeal',
    lifecycleVersion: 1,
    state,
    stateCategory,
  }
}

describe('an appeal case on the Appeals panel', () => {
  it('links the appeal to its case page and names its state', () => {
    setActivePackForTest(XX_APPEAL_CASES)
    show(view({ appeals: [caseAppeal('filed', 'open')] }))
    expect(screen.getByText('Filed March 1, 2027 by Abutter. Filed.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open the appeal' }).getAttribute('href')).toBe(
      '/staff/appeals/p1',
    )
    expect(screen.getByText('Resolve the appeal')).toBeTruthy()
  })

  it('offers no resolution once the appeal case has ended', () => {
    setActivePackForTest(XX_APPEAL_CASES)
    show(view({ appeals: [caseAppeal('upheld', 'closed_approved')] }))
    expect(screen.getByText('Filed March 1, 2027 by Abutter. Upheld.')).toBeTruthy()
    expect(screen.queryByText('Resolve the appeal')).toBeNull()
  })

  it.each([
    ['upheld', 'closed_approved', 'permit_upheld', 'permit upheld'],
    ['revoked', 'closed_other', 'permit_revoked', 'permit revoked'],
  ])('shows the resolution date of an appeal case that ended %s', (state, category, outcome, text) => {
    setActivePackForTest(XX_APPEAL_CASES)
    show(view({ appeals: [caseAppeal(state, category, { resolvedOn: '2027-04-21', outcome })] }))
    expect(
      screen.getByText(`Filed March 1, 2027 by Abutter. Resolved April 21, 2027: ${text}.`),
    ).toBeTruthy()
  })

  it('names the state of an appeal case that was withdrawn', () => {
    setActivePackForTest(XX_APPEAL_CASES)
    const withdrawn = { resolvedOn: '2027-04-21', outcome: 'withdraw' }
    show(view({ appeals: [caseAppeal('withdrawn', 'closed_other', withdrawn)] }))
    expect(screen.getByText('Filed March 1, 2027 by Abutter. Withdrawn.')).toBeTruthy()
  })
})
