import Link from 'next/link'
import { FactList } from '@/components/layout/PageHeader'
import { CasePanel } from '@/components/lifecycle/CasePanel'
import type { CaseDetail } from '@/features/enforcement/caseDetail'
import { CLOSE_MOVE } from '@/features/enforcement/caseTransitions'
import { duePhrase } from '@/features/enforcement/workPlan'
import type { CaseWorkPlan } from '@/features/enforcement/workPlanTypes'
import type { CasePanelView } from '@/features/lifecycle/panel/casePanelView'
import { formatCivilDate } from '@/lib/formatDate'
import { recordCaseMoveAction } from '../../cases/caseMoveActions'
import { CaseAssignee, type CaseAssigneeData } from './CaseAssignee'
import { CaseParcel } from './CaseParcel'
import { CaseMoreActions } from './CaseStatusForm'
import { CaseVisibility } from './CaseVisibility'
import type { Can } from './can'

export interface CaseRailProps {
  detail: CaseDetail
  can: Can
  assignee: CaseAssigneeData
  plan: CaseWorkPlan
  panel?: CasePanelView | null
}

function closeMoves(plan: CaseWorkPlan) {
  return plan.moves.filter((move) => move === CLOSE_MOVE)
}

function CaseMoves({ panel }: { panel: CasePanelView | null | undefined }) {
  return panel == null ? null : <CasePanel panel={panel} action={recordCaseMoveAction} />
}

function caseFacts(detail: CaseDetail) {
  const { row } = detail.staff
  return [
    {
      label: 'Parcel',
      value:
        row.parcelId === null ? (
          'Not linked'
        ) : (
          <Link href={`/staff/parcels/${row.parcelId}`}>Open the linked parcel</Link>
        ),
    },
    { label: 'Opened', value: formatCivilDate(row.openedOn) },
    ...(row.closedOn === null ? [] : [{ label: 'Closed', value: formatCivilDate(row.closedOn) }]),
    ...(row.closureReason === null || row.closureReason === ''
      ? []
      : [{ label: 'Reason for closing', value: row.closureReason }]),
  ]
}

function FactsBody({ detail, can }: { detail: CaseDetail; can: Can }) {
  return (
    <>
      <FactList facts={caseFacts(detail)} stacked />
      <CaseParcel detail={detail} can={can} />
      <CaseVisibility detail={detail} can={can} />
    </>
  )
}

export function CaseFacts({ detail, can, assignee }: Omit<CaseRailProps, 'plan'>) {
  return (
    <div className="flex flex-col gap-4">
      <CaseAssignee
        caseId={detail.staff.row.id}
        data={assignee}
        canManage={can.manage}
        card={false}
      />
      <FactsBody detail={detail} can={can} />
    </div>
  )
}

export function FactsAndActions(props: CaseRailProps) {
  return (
    <div className="flex flex-col gap-4">
      <CaseFacts detail={props.detail} can={props.can} assignee={props.assignee} />
      <CaseMoves panel={props.panel} />
      <CaseMoreActions detail={props.detail} moves={closeMoves(props.plan)} />
    </div>
  )
}

export function CaseRail({ detail, can, assignee, plan, panel }: CaseRailProps) {
  return (
    <>
      <CaseMoves panel={panel} />
      {closeMoves(plan).length === 0 && plan.heldNote === null ? null : (
        <div className="rail-card flex flex-col gap-3">
          <CaseMoreActions detail={detail} moves={closeMoves(plan)} note={plan.heldNote} />
        </div>
      )}
      <CaseAssignee caseId={detail.staff.row.id} data={assignee} canManage={can.manage} />
      <div className="rail-card">
        <FactsBody detail={detail} can={can} />
      </div>
    </>
  )
}

export function CaseDue({ plan }: { plan: CaseWorkPlan }) {
  if (plan.due === null) return null
  const late = plan.due.daysLeft < 0
  return (
    <p data-slot="case-due" className={late ? 'attention font-semibold' : undefined}>
      {duePhrase(plan.due)}
    </p>
  )
}

export function CaseHeldNote({ plan }: { plan: CaseWorkPlan }) {
  if (plan.heldNote === null) return null
  return <p className="m-0 text-sm text-muted-foreground">{plan.heldNote}</p>
}

export function CaseStrip(props: CaseRailProps) {
  return (
    <section aria-label="Status" data-plain className="rail-card flex flex-col gap-3 [&>*]:m-0">
      <CaseDue plan={props.plan} />
      <CaseHeldNote plan={props.plan} />
      <details>
        <summary className="text-sm">Facts and more actions</summary>
        <FactsAndActions {...props} />
      </details>
    </section>
  )
}
