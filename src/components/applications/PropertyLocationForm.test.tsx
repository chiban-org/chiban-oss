// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import { PropertyLocationForm } from './PropertyLocationForm'

afterEach(cleanup)

function show(props: { locationText: string | null; canRecord: boolean }) {
  render(
    <CsrfProvider token="t">
      <PropertyLocationForm applicationId="a1" action={vi.fn()} {...props} />
    </CsrfProvider>,
  )
}

describe('the property location form', () => {
  it('asks for the cross streets when nothing is recorded', () => {
    show({ locationText: null, canRecord: true })
    expect(screen.getByText('No property location is recorded for the notices yet.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record the property location' })).toBeTruthy()
    expect(screen.getByLabelText(/Cross streets/)).toBeTruthy()
  })

  it('shows the recorded location', () => {
    show({ locationText: '14 Orchard Lane, between Mill Street and Ferry Road', canRecord: true })
    expect(
      screen.getByText(
        'Property location for the notices: 14 Orchard Lane, between Mill Street and Ferry Road.',
      ),
    ).toBeTruthy()
  })

  it('shows only the location to someone who cannot record', () => {
    show({ locationText: null, canRecord: false })
    expect(screen.queryByRole('button')).toBeNull()
  })
})
