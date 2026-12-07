import { MoveForm as LifecycleMoveForm } from '@/components/lifecycle/MoveForm'
import type { ConfirmStep } from '@/components/useConfirmStep'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import type { ApplicationHearingsPanel } from '@/features/hearings/applicationPanel'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'
import type { CivilDate } from '@/types/civilDate'
import { BoardDecisionForm } from './boardDecisionSection'
import { recordMoveAction } from './caseMoveActions'
import { type InspectionsPanelData, IssueCertificateForm } from './inspectionsPanel'
import { MarkCompleteForm } from './panels'
import { StaffDecisionForms } from './staffDecisionForms'

export interface RoutedFormInput {
  view: StaffApplicationView
  hearings?: ApplicationHearingsPanel | null
  inspections: Pick<InspectionsPanelData, 'rowVersion' | 'today'>
  panel: { ref: CaseRef; rowVersion: number; today: CivilDate }
}

export interface RoutedLook {
  primary: boolean
  task?: string
  ending?: ConfirmStep
}

function FormOf({
  input,
  move,
  look,
}: {
  input: RoutedFormInput
  move: PanelMove
  look: RoutedLook
}) {
  const { view, panel } = input
  const variant = look.primary ? 'default' : 'outline'
  switch (move.form) {
    case 'acceptance':
      return <MarkCompleteForm view={view} variant={variant} />
    case 'staff_decision':
      return (
        <StaffDecisionForms
          view={view}
          move={move}
          rowVersion={panel.rowVersion}
          primary={look.primary}
        />
      )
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
    case 'incomplete_notice':
      return (
        <p>
          <a href="#completeness">Send the incomplete notice from the Completeness panel.</a>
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
          variant={variant}
        />
      )
    case 'generic':
      return (
        <LifecycleMoveForm
          applicationId={panel.ref.id}
          rowVersion={panel.rowVersion}
          move={move}
          action={recordMoveAction}
          variant={look.ending === undefined ? variant : 'destructive'}
          {...(look.task === undefined ? {} : { submitLabel: look.task })}
          {...(look.ending === undefined ? {} : { confirm: look.ending })}
        />
      )
  }
}

export function RoutedMoveForm({
  input,
  move,
  look = { primary: false },
}: {
  input: RoutedFormInput
  move: PanelMove
  look?: RoutedLook
}) {
  return (
    <div data-form={move.form}>
      <FormOf input={input} move={move} look={look} />
    </div>
  )
}
