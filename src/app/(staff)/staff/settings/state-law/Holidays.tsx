import { SectionHeader } from '@/components/layout/ListHeader'
import type { OfficeClosuresView } from '@/features/officeClosures/closuresView'
import { activePack } from '@/features/packs/registry'
import { formatCivilDate } from '@/lib/formatDate'
import { civilYear, compareCivil } from '@/types/civilDate'

interface HolidayRow {
  date: string
  holiday: string
  source: string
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
  return [...packRows, ...closureRows]
}

export function Holidays({ year, view }: { year: number; view: OfficeClosuresView }) {
  const rows = holidayRows(year, view)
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
                <td>{row.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
