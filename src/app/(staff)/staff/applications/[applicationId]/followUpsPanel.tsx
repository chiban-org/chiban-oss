import type { FollowUpItem, FollowUpsPanelData } from '@/features/followUps/panelData'
import { formatCivilDate } from '@/lib/formatDate'
import { formatCents } from '@/lib/money'
import { AmendmentForm, FilingForm, RefundForm, ReleaseForm } from './followUpForms'

const OPEN: readonly string[] = ['running', 'overdue']

function filingText(item: FollowUpItem): string {
  if (item.filing === null) {
    return item.status === 'overdue'
      ? `Was due ${formatCivilDate(item.dueOn)} and is not recorded.`
      : `Due ${formatCivilDate(item.dueOn)}.`
  }
  const filed = `Filed ${formatCivilDate(item.filing.filedOn)}, ${item.filing.reference}.`
  const { release, released } = item.filing
  const replacing =
    release === null
      ? filed
      : `${filed} Release of the earlier certificate filed ${formatCivilDate(release.filedOn)}, ${release.reference}.`
  return released === null
    ? replacing
    : `${replacing} Released ${formatCivilDate(released.filedOn)}, ${released.reference}.`
}

function RefundPrompt({
  data,
  refund,
}: {
  data: FollowUpsPanelData
  refund: NonNullable<FollowUpsPanelData['refund']>
}) {
  return (
    <>
      <p role="note">
        {`Refund the clerk's fee: ${formatCents(refund.cents)} (`}
        <a href={refund.citation.url}>{refund.citation.label}</a>
        {'). No land use restriction was imposed.'}
        {data.canRefund ? null : ' Someone who can refund payments refunds it here.'}
      </p>
      {data.canRefund ? <RefundForm data={data} cents={refund.cents} /> : null}
    </>
  )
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
      {data.refund === null ? null : <RefundPrompt data={data} refund={data.refund} />}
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
      {data.canRecord && data.mayRelease ? <ReleaseForm data={data} /> : null}
    </section>
  )
}
