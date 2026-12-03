import type { FollowUpItem, FollowUpsPanelData } from '@/features/followUps/panelData'
import { formatCivilDate } from '@/lib/formatDate'
import { AmendmentForm, FilingForm } from './followUpForms'

const OPEN: readonly string[] = ['running', 'overdue']

function filingText(item: FollowUpItem): string {
  if (item.filing === null) {
    return item.status === 'overdue'
      ? `Was due ${formatCivilDate(item.dueOn)} and is not recorded.`
      : `Due ${formatCivilDate(item.dueOn)}.`
  }
  const filed = `Filed ${formatCivilDate(item.filing.filedOn)}, ${item.filing.reference}.`
  const { release } = item.filing
  return release === null
    ? filed
    : `${filed} Release of the earlier certificate filed ${formatCivilDate(release.filedOn)}, ${release.reference}.`
}

function Item({ data, item }: { data: FollowUpsPanelData; item: FollowUpItem }) {
  const { citation } = item
  return (
    <li>
      <p>
        {`${item.label} `}
        {citation.url === null ? (
          `(${citation.label})`
        ) : (
          <a href={citation.url}>{citation.label}</a>
        )}
      </p>
      <p>{filingText(item)}</p>
      {data.canRecord && OPEN.includes(item.status) ? <FilingForm data={data} item={item} /> : null}
    </li>
  )
}

export function FollowUpsPanel({ data }: { data: FollowUpsPanelData }) {
  return (
    <section aria-label="Land use follow-ups" id="follow-ups">
      <h2>Land use follow-ups</h2>
      <ul>
        {data.items.map((item) => (
          <Item key={item.clockId} data={data} item={item} />
        ))}
      </ul>
      {data.conditions.length === 0 ? null : (
        <>
          <h3>Conditions in effect</h3>
          <ul>
            {data.conditions.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </>
      )}
      {data.canRecord && data.mayAmend ? <AmendmentForm data={data} /> : null}
    </section>
  )
}
