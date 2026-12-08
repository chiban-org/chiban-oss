// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CaseDetail } from '@/features/enforcement/caseDetail'
import { ALL_CAN, renderForm, stubDetail } from '@/test/enforcementRender'

vi.mock('../holdActions', () => ({
  placeDevelopmentHoldAction: vi.fn(),
  recordCivilActionAction: vi.fn(),
  releaseDevelopmentHoldAction: vi.fn(),
  revokeUnderHoldAction: vi.fn(),
  suspendUnderHoldAction: vi.fn(),
}))

const { RemedySection } = await import('./RemedySection')

afterEach(cleanup)

function lapsedDetail(offers: readonly string[]): CaseDetail {
  return stubDetail({
    today: '2027-07-20',
    findings: [{ id: 'f1', status: 'open' }],
    cure: {
      choices: [],
      rule: null,
      notices: [{ id: 'n1', findingIds: ['f1'], due: '2027-07-11', returnReceiptOn: null }],
    },
    remedies: {
      holdOffered: false,
      civilOffered: true,
      holds: [],
      permits: [],
      civilActions: [],
    },
    offers,
  })
}

describe('the civil action part of the remedies', () => {
  it('offers the civil action form once the cure period ran, where the case offers the move', () => {
    renderForm(
      <RemedySection
        detail={lapsedDetail(['file_civil_action'])}
        can={ALL_CAN}
        hosted={new Set()}
      />,
    )
    expect(screen.queryByText('Record a civil action', { selector: 'summary' })).not.toBeNull()
  })

  it('hides the civil action form where the case offers no civil action', () => {
    renderForm(<RemedySection detail={lapsedDetail(['close'])} can={ALL_CAN} hosted={new Set()} />)
    expect(screen.queryByText('Record a civil action', { selector: 'summary' })).toBeNull()
  })
})
