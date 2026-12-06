// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { CivilDate } from '@/types/civilDate'
import { CourtRulingForms } from './CourtRulingForm'

afterEach(cleanup)

const TODAY = '2027-07-01' as CivilDate

function show(court: Parameters<typeof CourtRulingForms>[0]['court']) {
  render(
    <CsrfProvider token="t">
      <CourtRulingForms court={court} today={TODAY} action={vi.fn()} />
    </CsrfProvider>,
  )
}

describe('the court ruling forms', () => {
  it('offers the court ruling for each pending petition and names the outcomes', () => {
    show({
      petitions: [{ id: 'p1', text: 'Court petition filed June 10, 2027' }],
      documents: [{ id: 'd1', label: 'Circuit Court order' }],
    })
    expect(screen.getByText('Court petition filed June 10, 2027')).toBeTruthy()
    expect(screen.getByRole('button', { name: "Record the court's ruling" })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Remanded' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Circuit Court order' })).toBeTruthy()
  })

  it('offers no court ruling without a pending petition', () => {
    show({ petitions: [], documents: [] })
    expect(screen.queryByRole('button', { name: "Record the court's ruling" })).toBeNull()
  })
})
