// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { MapAmendmentPanelData } from '@/features/mapAmendments/panelView'
import type { CivilDate } from '@/types/civilDate'

vi.mock('./mapAmendmentActions', () => ({
  recordRecommendationAction: vi.fn(),
  forwardWithoutRecommendationAction: vi.fn(),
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
}

function show(data: MapAmendmentPanelData) {
  render(
    <CsrfProvider token="t">
      <MapAmendmentPanel data={data} />
    </CsrfProvider>,
  )
}

describe('the map amendment panel', () => {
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
  })
})
