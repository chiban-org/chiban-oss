import { ActionForm } from '@/components/ActionForm'
import { DeciderSelect } from '@/components/lifecycle/DeciderSelect'
import { AreaField, TextField } from '@/components/staff/fields'
import type { ConfirmStep } from '@/components/useConfirmStep'
import { moveTask } from '@/features/applications/moveTasks'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'
import { staffDecisionAction } from './caseMoveActions'
import { moveConfirm } from './nextStepCard'

const APPROVALS: readonly string[] = ['approved', 'approved_with_conditions']

interface Choice {
  outcome: string
  label: string
  kind: 'approval' | 'denial' | 'other'
}

function choicesOf(move: PanelMove): Choice[] {
  const approval: Choice = {
    outcome: 'approved',
    label: moveTask('decided', false),
    kind: 'approval',
  }
  const choices: Choice[] = []
  for (const o of move.outcomes) {
    if (APPROVALS.includes(o.key)) {
      if (!choices.includes(approval)) choices.push(approval)
    } else if (o.key === 'denied') {
      choices.push({ outcome: o.key, label: moveTask('denied', false), kind: 'denial' })
    } else {
      choices.push({ outcome: o.key, label: o.label, kind: 'other' })
    }
  }
  return choices
}

function confirmOf(view: StaffApplicationView, choice: Choice): ConfirmStep | undefined {
  if (choice.kind === 'other') return undefined
  return moveConfirm(view, choice.kind === 'denial' ? 'denied' : 'decided')
}

function variantOf(choice: Choice, primary: boolean): 'default' | 'outline' | 'destructive' {
  if (choice.kind === 'denial') return 'destructive'
  return primary && choice.kind === 'approval' ? 'default' : 'outline'
}

export function StaffDecisionForms({
  view,
  move,
  rowVersion,
  primary = false,
}: {
  view: StaffApplicationView
  move: PanelMove
  rowVersion: number
  primary?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-3">
      {choicesOf(move).map((choice) => (
        <ActionForm
          key={choice.outcome}
          action={staffDecisionAction}
          submitLabel={choice.label}
          variant={variantOf(choice, primary)}
          compact
          confirm={confirmOf(view, choice)}
        >
          <input type="hidden" name="applicationId" value={view.id} />
          <input type="hidden" name="expectedRowVersion" value={rowVersion} />
          <input type="hidden" name="transitionKey" value={move.transitionKey} />
          <input type="hidden" name="outcome" value={choice.outcome} />
          <DeciderSelect deciders={move.deciders} />
          <TextField
            label="Date of the decision"
            name={move.dateKey}
            type="date"
            defaultValue={move.latestOn}
            max={move.latestOn}
            {...(move.earliestOn === null ? {} : { min: move.earliestOn })}
            required
          />
          {choice.kind === 'denial' ? (
            <AreaField
              label="Reason for the denial"
              name="note"
              hint="At least 10 characters. It is printed on the decision letter."
              minLength={10}
              maxLength={2000}
              required
            />
          ) : null}
        </ActionForm>
      ))}
    </div>
  )
}
