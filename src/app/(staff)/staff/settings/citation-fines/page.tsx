import type { Metadata } from 'next'
import Link from 'next/link'
import { SettingsHeader } from '@/components/settings/SettingsHeader'
import { NoPermission } from '@/components/staff/NoPermission'
import { hasCapability } from '@/features/authz/capabilities'
import { packCitationRule } from '@/features/citations/citationRule'
import { type FineEntryView, listFineEntries } from '@/features/citations/fineSchedule'
import { configKindLabel } from '@/features/config/kindLabels'
import { formatCivilDate } from '@/lib/formatDate'
import { formatCents } from '@/lib/money'
import { requireStaffContext } from '@/server/requireStaff'
import { AddFineEntryForm, EndFineEntryForm } from './FineScheduleForms'

export const metadata: Metadata = { title: 'Citation fine schedule' }

export const dynamic = 'force-dynamic'

const TITLE = 'Citation fine schedule'

function fineText(entry: FineEntryView): string {
  if (entry.fineCents !== null) return `${formatCents(entry.fineCents)}.`
  return `${formatCents(entry.uncontestedFineCents ?? 0)} if not contested, up to ${formatCents(entry.contestedMaxCents ?? 0)} if contested.`
}

function fineEntryLine(entry: FineEntryView): string {
  const ends =
    entry.effectiveTo === null
      ? ''
      : ` No longer applies from ${formatCivilDate(entry.effectiveTo)}.`
  return `${entry.ordinanceSection}, ${entry.label}: ${fineText(entry)} Effective ${formatCivilDate(entry.effectiveFrom)}.${ends}`
}

export default async function CitationFinesPage() {
  const ctx = await requireStaffContext()
  if (!(await hasCapability(ctx.db, ctx.actor.userId, 'config.edit', ctx.signal))) {
    return <NoPermission title={TITLE} action="change town settings" />
  }
  const rule = packCitationRule()
  if (rule === null) {
    return (
      <main>
        <SettingsHeader title={TITLE} lead="State law here gives the town no citation fines." />
      </main>
    )
  }
  const entries = await listFineEntries(ctx.db, ctx.signal)
  return (
    <main>
      <SettingsHeader
        title={TITLE}
        lead="The fines the town's ordinances set for each violation a code enforcement officer may cite. A change is a new entry plus an end date on the old one."
      />
      <section aria-label="Fines in the schedule" className="mb-8 max-w-xl">
        <h2>Fines</h2>
        {entries.length === 0 ? (
          <p>No fines have been added.</p>
        ) : (
          <ul className="grid gap-2">
            {entries.map((entry) => (
              <li key={entry.id} className="grid gap-2 rounded-md border p-3">
                <p>{fineEntryLine(entry)}</p>
                <p className="text-sm text-muted-foreground">{entry.offerLabel}</p>
                {entry.offerOpenNow ? null : (
                  <p>
                    Not offered until the town turns on the options for this group in{' '}
                    <Link href="/staff/settings/local_options" className="underline">
                      {configKindLabel('local_options')}
                    </Link>
                    .
                  </p>
                )}
                {entry.effectiveTo === null ? (
                  <EndFineEntryForm entryId={entry.id} label={entry.ordinanceSection} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Add a fine" className="max-w-xl">
        <h2>Add a fine</h2>
        <AddFineEntryForm
          offers={rule.offers.map((o) => [o.key, o.label] as const)}
          confirmation={rule.civilOffenseCitation}
        />
      </section>
    </main>
  )
}
