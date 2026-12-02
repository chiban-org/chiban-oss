// @vitest-environment jsdom
import { KY_PACK } from '@packs/ky'
import { ME_PACK } from '@packs/me'
import { NH_PACK } from '@packs/nh'
import { nhLegalHolidays } from '@packs/nh/holidays'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { OfficeClosuresView } from '@/features/officeClosures/closuresView'
import { setActivePackForTest } from '@/features/packs/registry'
import { formatCivilDate } from '@/lib/formatDate'
import { XX_PACK } from '@/test/packs/xx'
import type { CivilDate } from '@/types/civilDate'
import { Holidays } from './Holidays'

vi.mock('@/components/CsrfField', () => ({ CsrfField: () => null }))
vi.mock('../office-closures/actions', () => ({
  setHolidayBookingClosedAction: () => Promise.resolve({ ok: true, message: '' }),
}))

afterEach(() => {
  cleanup()
  setActivePackForTest(ME_PACK)
})
beforeAll(() => setActivePackForTest(ME_PACK))
afterAll(() => setActivePackForTest(null))

const NO_LEGAL = { townLegalHolidays: [], bookingClosedKeys: [], offersLegalHolidays: false }
const EMPTY_VIEW: OfficeClosuresView = {
  optionalHolidays: [],
  observedKeys: [],
  closures: [],
  ...NO_LEGAL,
}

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
    ...NO_LEGAL,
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
      ...NO_LEGAL,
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

  it('gives each legal holiday a booking switch that is on only for a marked holiday', () => {
    setActivePackForTest(KY_PACK)
    const view = { ...EMPTY_VIEW, bookingClosedKeys: ['ky.holiday.robert_e_lee_day'] }
    render(<Holidays year={2027} view={view} />)
    const section = screen.getByRole('region', { name: 'Holidays Chiban skips' })
    const switches = within(section).getAllByRole('checkbox', {
      name: 'Closed for inspection booking',
    })
    expect(switches.length).toBeGreaterThan(20)
    expect(switches.filter((box) => box.getAttribute('aria-checked') === 'true').length).toBe(2)
  })

  it('shows no booking switch under a pack without legal holidays', () => {
    render(<Holidays year={2027} view={EMPTY_VIEW} />)
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('lists a town legal holiday with its reason last', () => {
    setActivePackForTest(KY_PACK)
    const view: OfficeClosuresView = {
      ...EMPTY_VIEW,
      townLegalHolidays: [
        {
          id: 't1',
          closedOn: '2027-11-26' as CivilDate,
          reason: 'Day of thanksgiving proclaimed by the Governor',
          closesBooking: true,
        },
      ],
    }
    render(<Holidays year={2027} view={view} />)
    const section = screen.getByRole('region', { name: 'Holidays Chiban skips' })
    const rows = within(section).getAllByRole('row')
    const last = within(rows[rows.length - 1] as HTMLElement)
      .getAllByRole('cell')
      .map((cell) => cell.textContent)
    expect(last).toEqual([
      'November 26, 2027',
      'Day of thanksgiving proclaimed by the Governor',
      'Town legal holiday, closed for inspection booking',
    ])
  })
})
