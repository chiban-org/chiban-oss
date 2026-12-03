import Link from 'next/link'
import { PublicPager } from '@/components/public/PublicPager'
import type { PublicPage } from '@/features/hearings/publicMeetings'
import type { PublicLegislativeOutcome } from '@/features/mapAmendments/legislativeOutcomes'

function AmendmentRow({ outcome }: { outcome: PublicLegislativeOutcome }) {
  const { parcel } = outcome
  return (
    <li className="record-item flex flex-col gap-1 pb-3">
      <p className="m-0 flex flex-wrap items-baseline gap-x-3">
        <Link
          href={`/parcels/${parcel.id}#record-${outcome.applicationId}`}
          className="whitespace-nowrap font-semibold"
        >
          {outcome.applicationNumber}
        </Link>
        <span className="font-semibold">{outcome.result}</span>
        <span>{outcome.text}</span>
      </p>
      <Link href={`/parcels/${parcel.id}`} className="self-start">
        {parcel.address ?? 'Parcel with no site address on file'}
      </Link>
    </li>
  )
}

export function AmendmentSection({
  outcomes,
  page,
  hrefFor,
}: {
  outcomes: readonly PublicLegislativeOutcome[]
  page: PublicPage
  hrefFor: (page: number) => string
}) {
  if (outcomes.length === 0 && page.page === 1) return null
  return (
    <section aria-labelledby="amendments-heading">
      <h2 id="amendments-heading">Zoning map amendments</h2>
      <ul className="list-none p-0">
        {outcomes.map((o) => (
          <AmendmentRow key={o.applicationId} outcome={o} />
        ))}
      </ul>
      <PublicPager
        label="Zoning map amendment pages"
        {...page}
        hrefFor={hrefFor}
        newer="Newer amendments"
        older="Older amendments"
      />
    </section>
  )
}
