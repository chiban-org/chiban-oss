// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { CivilDate } from '@/types/civilDate'
import { AmendmentSection } from './amendmentSection'

afterEach(cleanup)

describe('the zoning map amendment list', () => {
  it('lists each decided amendment with its outcome line and parcel', () => {
    render(
      <AmendmentSection
        outcomes={[
          {
            applicationId: 'a1',
            applicationNumber: 'MA-2027-0001',
            outcome: 'denied',
            result: 'Became final by operation of law: disapproved',
            text: 'The recommendation became final by operation of law on June 8, 2027.',
            decidedOn: '2027-06-08' as CivilDate,
            parcel: { id: 'p1', address: '12 Heron Lane' },
          },
        ]}
        page={{ page: 1, hasNext: false }}
        hrefFor={(page) => `/meetings?amendments=${page}`}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Zoning map amendments' })).toBeTruthy()
    expect(screen.getByText('MA-2027-0001')).toBeTruthy()
    expect(
      screen.getByText('The recommendation became final by operation of law on June 8, 2027.'),
    ).toBeTruthy()
    expect(screen.getByText('Became final by operation of law: disapproved')).toBeTruthy()
    expect(screen.getByText('12 Heron Lane')).toBeTruthy()
  })

  it('shows nothing in a town with no decided amendments', () => {
    const { container } = render(
      <AmendmentSection outcomes={[]} page={{ page: 1, hasNext: false }} hrefFor={() => ''} />,
    )
    expect(container.innerHTML).toBe('')
  })
})
