import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/layout/PageHeader'
import { CasePanel } from '@/components/lifecycle/CasePanel'
import { MoveForm } from '@/components/lifecycle/MoveForm'
import { NoPermission } from '@/components/staff/NoPermission'
import { type AppealCaseView, loadAppealCaseView } from '@/features/appeals/appealCaseView'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'
import { requireStaffContext } from '@/server/requireStaff'
import { isUuid } from '@/utils/uuid'
import { recordCaseMoveAction } from '../../cases/caseMoveActions'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'Appeal' }

function OwnedMovePointer({ copy, href }: { copy: string; href: string | undefined }) {
  return <p>{href === undefined ? copy : <a href={href}>{copy}</a>}</p>
}

function moveBody(view: AppealCaseView) {
  return (move: PanelMove) =>
    move.ownedBy === undefined ? (
      <MoveForm
        applicationId={view.panel.ref.id}
        owner={view.panel.ref}
        rowVersion={view.panel.rowVersion}
        move={move}
        action={recordCaseMoveAction}
      />
    ) : (
      <OwnedMovePointer copy={move.ownedBy} href={view.ownedHrefs[move.transitionKey]} />
    )
}

export default async function AppealPage({ params }: { params: Promise<{ appealId: string }> }) {
  const { appealId } = await params
  if (!isUuid(appealId)) notFound()
  const { db, actor, signal } = await requireStaffContext()
  const view = await loadAppealCaseView(db, actor, appealId, signal)
  if (view === 'forbidden') return <NoPermission title="Appeal" action="work with appeals" />
  if (view === null) notFound()
  return (
    <main>
      <PageHeader
        kicker={
          <Link href={`/staff/applications/${view.applicationId}`}>
            {`Appeal of ${view.applicationNumber}`}
          </Link>
        }
        title={view.routeLabel}
        lead={view.filedText}
      />
      <CasePanel panel={view.panel} action={recordCaseMoveAction} renderForm={moveBody(view)} />
    </main>
  )
}
