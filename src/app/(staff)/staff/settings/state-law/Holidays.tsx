import { ActionForm } from '@/components/ActionForm'
import { SectionHeader } from '@/components/layout/ListHeader'
import { CheckField } from '@/components/staff/fields'
import type { OfficeClosuresView } from '@/features/officeClosures/closuresView'
import { activePack } from '@/features/packs/registry'
import { formatCivilDate } from '@/lib/formatDate'
import { civilYear, compareCivil } from '@/types/civilDate'
import { setHolidayBookingClosedAction } from '../office-closures/actions'

interface HolidayRow {
  date: string
  holiday: string
  source: string
  bookingKey?: string
}

function holidayRows(year: number, view: OfficeClosuresView): HolidayRow[] {
  const pack = activePack()
  const observedKeys = new Set(view.observedKeys)
  const packRows = [...pack.holidays(year), ...pack.holidays(year + 1)].flatMap((holiday) => {
    if (holiday.status === 'closed_by_law') {
      return [{ date: holiday.date, holiday: holiday.name, source: holiday.citation }]
    }
    if (holiday.status === 'legal_holiday') {
      return [
        {
          date: holiday.date,
          holiday: holiday.name,
          source: `${holiday.citation}, a legal holiday whether or not the office is open`,
          bookingKey: holiday.key,
        },
      ]
    }
    if (!observedKeys.has(holiday.key)) return []
    return [
      {
        date: holiday.date,
        holiday: holiday.name,
        source: `${holiday.citation}, observed by the town`,
      },
    ]
  })
  const closureRows = view.closures
    .filter((closure) => [year, year + 1].includes(civilYear(closure.closedOn)))
    .sort((a, b) => compareCivil(a.closedOn, b.closedOn))
    .map((closure) => ({
      date: closure.closedOn,
      holiday: `Office closed: ${closure.reason}`,
      source: 'Town closure',
    }))
  const townLegalRows = view.townLegalHolidays
    .filter((holiday) => [year, year + 1].includes(civilYear(holiday.closedOn)))
    .sort((a, b) => compareCivil(a.closedOn, b.closedOn))
    .map((holiday) => ({
      date: holiday.closedOn,
      holiday: holiday.reason,
      source: holiday.closesBooking
        ? 'Town legal holiday, closed for inspection booking'
        : 'Town legal holiday',
    }))
  return [...packRows, ...closureRows, ...townLegalRows]
}

function BookingSwitch({ row, closedKeys }: { row: HolidayRow; closedKeys: ReadonlySet<string> }) {
  if (row.bookingKey === undefined) return null
  return (
    <ActionForm
      action={setHolidayBookingClosedAction}
      submitLabel="Save"
      submitAccessibleLabel={`Save whether inspections are closed on ${row.holiday}`}
      compact
    >
      <input type="hidden" name="holidayKey" value={row.bookingKey} />
      <CheckField
        name="closed"
        label="Closed for inspection booking"
        defaultChecked={closedKeys.has(row.bookingKey)}
      />
    </ActionForm>
  )
}

export function Holidays({ year, view }: { year: number; view: OfficeClosuresView }) {
  const rows = holidayRows(year, view)
  const closedKeys = new Set(view.bookingClosedKeys)
  return (
    <section aria-labelledby="holidays-skipped">
      <SectionHeader
        id="holidays-skipped"
        title="Holidays Chiban skips"
        lead="Chiban treats these as non-business days when it works out a deadline."
      />
      <div className="table-panel">
        <table className="w-full text-sm">
          <caption className="sr-only">{`Holidays for ${year} and ${year + 1}`}</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Holiday</th>
              <th scope="col">Source</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${row.date}-${String(index)}`}>
                <td>{formatCivilDate(row.date)}</td>
                <td>{row.holiday}</td>
                <td>
                  {row.source}
                  <BookingSwitch row={row} closedKeys={closedKeys} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
