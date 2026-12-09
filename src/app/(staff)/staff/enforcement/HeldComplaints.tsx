import { ActionForm } from '@/components/ActionForm'
import type { HeldComplaintRow } from '@/features/enforcement/heldComplaints'
import { formatCivilDate } from '@/lib/formatDate'
import { openHeldComplaintAction } from './actions'

const LEAD =
  'These complaints are on parcels in an area where the town does not take enforcement cases. They stay with staff and never appear on public pages. Open a case once the parcel is in an area that takes them; the photos move to the case.'

function photoCount(n: number): string {
  if (n === 0) return 'No photos'
  return n === 1 ? '1 photo' : `${n} photos`
}

export function HeldComplaints({ rows }: { rows: readonly HeldComplaintRow[] }) {
  if (rows.length === 0) return null
  return (
    <section aria-labelledby="held-complaints-heading">
      <h2 id="held-complaints-heading">Complaints held for staff</h2>
      <p className="max-w-[65ch]">{LEAD}</p>
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <p>
              <strong>{row.number}</strong>
              {`, received ${formatCivilDate(row.receivedOn)}, ${row.locationText}. ${photoCount(row.photoSha256s.length)}.`}
            </p>
            <p className="max-w-[65ch]">{row.description}</p>
            <ActionForm action={openHeldComplaintAction} submitLabel="Open a case" compact>
              <input type="hidden" name="heldComplaintId" value={row.id} />
            </ActionForm>
          </li>
        ))}
      </ul>
    </section>
  )
}
