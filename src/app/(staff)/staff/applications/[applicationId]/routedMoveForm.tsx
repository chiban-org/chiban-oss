import { MoveForm as LifecycleMoveForm } from '@/components/lifecycle/MoveForm'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import { moveTask } from '@/features/applications/workPlan'
import type { ApplicationHearingsPanel } from '@/features/hearings/applicationPanel'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'
import type { CivilDate } from '@/types/civilDate'
import { BoardDecisionForm } from './boardDecisionSection'
import { recordMoveAction } from './caseMoveActions'
import { type InspectionsPanelData, IssueCertificateForm } from './inspectionsPanel'
import { MoveForm as StaffMoveForm } from './nextStepCard'
import { MarkCompleteForm } from './panels'

export interface RoutedFormInput {
  view: StaffApplicationView
  hearings?: ApplicationHearingsPanel | null
  inspections: Pick<InspectionsPanelData, 'rowVersion' | 'today'>
  panel: { ref: CaseRef; rowVersion: number; today: CivilDate }
}

function StaffDecisionForms({ view, move }: { view: StaffApplicationView; move: PanelMove }) {
  const keys = move.outcomes.map((o) => o.key)
  const approves = keys.some((k) => k !== 'denied')
  const denies = keys.includes('denied')
  return (
    <div className="flex flex-wrap gap-3">
      {approves ? (
        <StaffMoveForm
          view={view}
          to="decided"
          label={moveTask('decided', false)}
          variant="default"
          deciders={move.deciders}
        />
      ) : null}
      {denies ? (
        <StaffMoveForm
          view={view}
          to="denied"
          label={moveTask('denied', false)}
          variant="destructive"
          deciders={move.deciders}
        />
      ) : null}
    </div>
  )
}

function FormOf({ input, move }: { input: RoutedFormInput; move: PanelMove }) {
  const { view, panel } = input
  switch (move.form) {
    case 'acceptance':
      return <MarkCompleteForm view={view} variant="default" />
    case 'staff_decision':
      return <StaffDecisionForms view={view} move={move} />
    case 'board_acceptance':
      return (
        <p>
          <a href="#board">Record the completeness vote from the board panel.</a>
        </p>
      )
    case 'hearing':
      return (
        <p>
          <a href="#hearings">Schedule the hearing from the hearings panel.</a>
        </p>
      )
    case 'certification':
      return (
        <p>
          <a href="#board">Record the certification request from the board panel.</a>
        </p>
      )
    case 'board_decision':
      return <BoardDecisionForm hearings={input.hearings ?? null} move={move} />
    case 'certificate':
      return (
        <IssueCertificateForm
          applicationId={panel.ref.id}
          rowVersion={input.inspections.rowVersion}
          today={input.inspections.today}
        />
      )
    case 'generic':
      return (
        <LifecycleMoveForm
          applicationId={panel.ref.id}
          rowVersion={panel.rowVersion}
          move={move}
          action={recordMoveAction}
        />
      )
  }
}

export function RoutedMoveForm({ input, move }: { input: RoutedFormInput; move: PanelMove }) {
  return (
    <div data-form={move.form}>
      <FormOf input={input} move={move} />
    </div>
  )
}
