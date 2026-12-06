import { MoveForm } from '@/components/lifecycle/MoveForm'
import type { ConfirmStep } from '@/components/useConfirmStep'
import type { PlanEnding } from '@/features/applications/plan/planTypes'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import type { CasePanelView } from '@/features/lifecycle/panel/casePanelView'
import { recordMoveAction } from './caseMoveActions'

const ENDS = 'This ends the application. It cannot be undone.'

export function endingConfirm(label: string, number: string, task: string): ConfirmStep {
  return { title: `${label} ${number}?`, body: ENDS, confirmLabel: task }
}

export function EndingMoves({
  view,
  endings,
  panel,
}: {
  view: StaffApplicationView
  endings: readonly PlanEnding[]
  panel: CasePanelView | null
}) {
  if (panel === null) return null
  return endings.map((ending) => {
    const move = panel.moves.find((m) => m.transitionKey === ending.transitionKey)
    if (move === undefined) return null
    return (
      <MoveForm
        key={move.transitionKey}
        applicationId={panel.ref.id}
        rowVersion={panel.rowVersion}
        move={move}
        action={recordMoveAction}
        submitLabel={ending.task}
        variant="destructive"
        confirm={endingConfirm(move.label, view.number, ending.task)}
      />
    )
  })
}
