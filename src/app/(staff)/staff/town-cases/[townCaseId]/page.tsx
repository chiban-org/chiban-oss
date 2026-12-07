import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/layout/PageHeader'
import { CasePanel } from '@/components/lifecycle/CasePanel'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { type ReachedApplication, townCaseView } from '@/features/townCases/townCaseView'
import { formatCivilDate } from '@/lib/formatDate'
import { requireStaffContext } from '@/server/requireStaff'
import { isUuid } from '@/utils/uuid'
import { recordCaseMoveAction } from '../../cases/caseMoveActions'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'Town case' }

function Reached({ reaches }: { reaches: ReachedApplication[] }) {
  return (
    <section aria-label="Applications this case reaches" className="mt-6">
      <h2>Applications this case reaches</h2>
      {reaches.length === 0 ? (
        <p>This case reaches no application yet.</p>
      ) : (
        <ul>
          {reaches.map((r) => (
            <li key={`${r.id}:${r.linkLabel}`}>
              <Link href={`/staff/applications/${r.id}`}>{r.number}</Link>
              {`: ${r.linkLabel}`}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default async function TownCasePage({
  params,
}: {
  params: Promise<{ townCaseId: string }>
}) {
  const { townCaseId } = await params
  if (!isUuid(townCaseId)) notFound()
  const { db, actor, signal } = await requireStaffContext()
  const view = await townCaseView(db, townCaseId, actor)
  if (view === null) notFound()
  const panel = await loadCasePanel(db, { kind: 'town_case', id: townCaseId }, actor, signal)
  const facts = [
    { label: 'Kind', value: view.kindLabel },
    { label: 'Filed', value: formatCivilDate(view.filedOn) },
    ...(view.applicantName === null ? [] : [{ label: 'Petitioner', value: view.applicantName }]),
  ]
  return (
    <main>
      <PageHeader title={`${view.number}: ${view.subject}`} status={view.status} facts={facts} />
      {panel === null ? null : <CasePanel panel={panel} action={recordCaseMoveAction} />}
      <Reached reaches={view.reaches} />
    </main>
  )
}
