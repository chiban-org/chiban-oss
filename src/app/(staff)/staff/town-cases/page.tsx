import type { Metadata } from 'next'
import Link from 'next/link'
import { ActionForm } from '@/components/ActionForm'
import { PageHeader } from '@/components/layout/PageHeader'
import { SelectField, TextField } from '@/components/staff/fields'
import { hasCapability } from '@/features/authz/capabilities'
import { townToday } from '@/features/town/today'
import { townLifecycleLabel, townLifecycles } from '@/features/townCases/townCases'
import { type TownCaseLine, townCaseLines } from '@/features/townCases/townCaseView'
import { formatCivilDate } from '@/lib/formatDate'
import { requireStaffContext } from '@/server/requireStaff'
import { openTownCaseAction } from './actions'

export const metadata: Metadata = { title: 'Town cases' }

export const dynamic = 'force-dynamic'

const LEAD =
  'Cases the town itself carries, such as a challenge to an ordinance or a published bylaw notice. While one stands, it can hold or reach the applications state law names.'

function OpenForm({ today }: { today: string }) {
  const options = townLifecycles().map((l) => [l.key, townLifecycleLabel(l)] as const)
  return (
    <section aria-label="Open a town case" className="max-w-xl">
      <h2>Open a town case</h2>
      <ActionForm action={openTownCaseAction} submitLabel="Open town case">
        <SelectField label="Kind of case" name="lifecycleKey" options={options} />
        <TextField label="What the case is about" name="subject" required />
        <TextField label="Petitioner (optional)" name="applicantName" />
        <TextField label="Filed on" name="filedOn" type="date" defaultValue={today} required />
      </ActionForm>
    </section>
  )
}

function CaseList({ lines }: { lines: TownCaseLine[] }) {
  if (lines.length === 0) return <p>No town cases yet.</p>
  return (
    <ul className="list-none divide-y p-0">
      {lines.map((c) => (
        <li key={c.id} className="py-3">
          <Link href={`/staff/town-cases/${c.id}`}>{`${c.number}: ${c.subject}`}</Link>
          <p className="m-0">{`${c.status}. Filed ${formatCivilDate(c.filedOn)}.`}</p>
        </li>
      ))}
    </ul>
  )
}

export default async function TownCasesPage() {
  const { db, actor, signal } = await requireStaffContext()
  const declared = townLifecycles().length > 0
  const [lines, mayOpen, today] = await Promise.all([
    townCaseLines(db),
    hasCapability(db, actor.userId, 'config.edit', signal),
    townToday(db, new Date(), signal),
  ])
  return (
    <main>
      <PageHeader title="Town cases" lead={LEAD} />
      {declared ? null : <p>State law here declares no town cases.</p>}
      {declared && mayOpen ? <OpenForm today={today} /> : null}
      <section aria-label="Town cases" className="mt-6">
        <h2>Cases</h2>
        <CaseList lines={lines} />
      </section>
    </main>
  )
}
