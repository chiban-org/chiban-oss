import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/layout/PageHeader'
import { CasePanel } from '@/components/lifecycle/CasePanel'
import { NoPermission } from '@/components/staff/NoPermission'
import { CaseKindSchema, type CaseRef } from '@/features/lifecycle/caseRef'
import { viewableCasePanel } from '@/features/lifecycle/panel/viewableCasePanel'
import { hasCaseTable } from '@/features/lifecycle/store/caseRow'
import { requireStaffContext } from '@/server/requireStaff'
import { isUuid } from '@/utils/uuid'
import { recordCaseMoveAction } from '../../caseMoveActions'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'Case' }

function caseRefOf(caseKind: string, caseId: string): CaseRef | null {
  const kind = CaseKindSchema.safeParse(caseKind)
  if (!kind.success || kind.data === 'application' || !hasCaseTable(kind.data)) return null
  return isUuid(caseId) ? { kind: kind.data, id: caseId } : null
}

export default async function CasePage({
  params,
}: {
  params: Promise<{ caseKind: string; caseId: string }>
}) {
  const { caseKind, caseId } = await params
  const ref = caseRefOf(caseKind, caseId)
  if (ref === null) notFound()
  const { db, actor, signal } = await requireStaffContext()
  const panel = await viewableCasePanel(db, ref, actor, signal)
  if (panel === 'forbidden') return <NoPermission title="Case" action="see this case" />
  if (panel === null) notFound()
  return (
    <>
      <PageHeader title={panel.state.label} />
      <CasePanel panel={panel} action={recordCaseMoveAction} />
    </>
  )
}
