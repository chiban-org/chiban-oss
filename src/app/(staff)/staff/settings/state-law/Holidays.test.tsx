// @vitest-environment jsdom
import { KY_PACK } from '@packs/ky'
import { ME_PACK } from '@packs/me'
import { NH_PACK } from '@packs/nh'
import { nhLegalHolidays } from '@packs/nh/holidays'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { OfficeClosuresView } from '@/features/officeClosures/closuresView'
import { setActivePackForTest } from '@/features/packs/registry'
import { formatCivilDate } from '@/lib/formatDate'
import { XX_PACK } from '@/test/packs/xx'
import type { CivilDate } from '@/types/civilDate'
import { Holidays } from './Holidays'

afterEach(() => {
  cleanup()
  setActivePackForTest(ME_PACK)
})
beforeAll(() => setActivePackForTest(ME_PACK))
afterAll(() => setActivePackForTest(null))

const EMPTY_VIEW: OfficeClosuresView = { optionalHolidays: [], observedKeys: [], closures: [] }

function lanternView(observed: boolean): OfficeClosuresView {
  return {
    optionalHolidays: [
      {
        key: 'lantern_day',
        name: 'Lantern Day',
        citation: 'Vellmora Calendar Act 6',
        nextDate: '2027-10-14' as CivilDate,
        observed,
      },
    ],
    observedKeys: observed ? ['lantern_day'] : [],
    closures: [{ id: 'c1', closedOn: '2027-12-08' as CivilDate, reason: 'Snow' }],
  }
}

describe('Holidays', () => {
  it('lists Thanksgiving for the current year and the next', () => {
    render(<Holidays year={2027} view={EMPTY_VIEW} />)
    const section = screen.getByRole('region', { name: 'Holidays Chiban skips' })
    expect(within(section).getByText('November 25, 2027')).toBeTruthy()
    expect(within(section).getAllByText(/^Thanksgiving/).length).toBe(2)
    expect(within(section).getByText('November 23, 2028')).toBeTruthy()
  })

  it('gives each holiday its citation', () => {
    render(<Holidays year={2027} view={EMPTY_VIEW} />)
    const section = screen.getByRole('region', { name: 'Holidays Chiban skips' })
    const rows = within(section).getAllByRole('row').slice(1)
    expect(rows.length).toBeGreaterThan(10)
    for (const row of rows) {
      const cells = within(row).getAllByRole('cell')
      expect(cells).toHaveLength(3)
      expect(cells[2]?.textContent.trim()).not.toBe('')
    }
  })

  it('keeps the NH rows and their order with an empty view', () => {
    setActivePackForTest(NH_PACK)
    render(<Holidays year={2027} view={EMPTY_VIEW} />)
    const section = screen.getByRole('region', { name: 'Holidays Chiban skips' })
    const first = within(section)
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[0]?.textContent)
    expect(first).toEqual(
      [...nhLegalHolidays(2027), ...nhLegalHolidays(2028)].map((h) => formatCivilDate(h.date)),
    )
  })

  it('shows an observed optional holiday and the one-off closures last', () => {
    setActivePackForTest(XX_PACK)
    render(<Holidays year={2027} view={lanternView(true)} />)
    const section = screen.getByRole('region', { name: 'Holidays Chiban skips' })
    expect(within(section).getByText('October 14, 2027')).toBeTruthy()
    expect(within(section).getAllByText('Lantern Day').length).toBe(2)
    expect(
      within(section).getAllByText('Vellmora Calendar Act 6, observed by the town').length,
    ).toBe(2)
    const rows = within(section).getAllByRole('row')
    const last = within(rows[rows.length - 1] as HTMLElement)
      .getAllByRole('cell')
      .map((cell) => cell.textContent)
    expect(last).toEqual(['December 8, 2027', 'Office closed: Snow', 'Town closure'])
  })

  it('omits an optional holiday the town does not observe', () => {
    setActivePackForTest(XX_PACK)
    render(<Holidays year={2027} view={lanternView(false)} />)
    const section = screen.getByRole('region', { name: 'Holidays Chiban skips' })
    expect(within(section).queryByText('Lantern Day')).toBeNull()
    expect(within(section).getAllByText('Founding Day').length).toBe(2)
  })

  it('shows an observed holiday that has no upcoming occurrence', () => {
    setActivePackForTest(XX_PACK)
    const view: OfficeClosuresView = {
      optionalHolidays: [],
      observedKeys: ['lantern_day'],
      closures: [],
    }
    render(<Holidays year={2027} view={view} />)
    const section = screen.getByRole('region', { name: 'Holidays Chiban skips' })
    expect(within(section).getAllByText('Lantern Day').length).toBe(2)
  })

  it('describes a legal holiday as counted whether or not the office is open', () => {
    setActivePackForTest(KY_PACK)
    render(<Holidays year={2027} view={EMPTY_VIEW} />)
    const section = screen.getByRole('region', { name: 'Holidays Chiban skips' })
    expect(
      within(section).getAllByText(
        'KRS 2.110(1), a legal holiday whether or not the office is open',
      ).length,
    ).toBeGreaterThan(20)
  })
})
