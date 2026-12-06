import type { ReactNode } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { DeciderSelect } from '@/components/lifecycle/DeciderSelect'
import { AreaField, SelectField, TextField } from '@/components/staff/fields'
import type { ConfirmStep } from '@/components/useConfirmStep'
import { isInForce } from '@/features/applications/applicationStage'
import { hasBoardClassification, moveTask } from '@/features/applications/moveTasks'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import type { PanelDecider } from '@/features/lifecycle/panel/moveDeciders'
import { setSubstepAction, transitionAction } from './actions'
import { renewAction } from './buildingActions'

type MoveTarget = StaffApplicationView['state']

const ENDING_VERBS: ReadonlyMap<string, string> = new Map([
  ['closed', 'Close'],
  ['denied', 'Deny'],
  ['withdrawn', 'Withdraw'],
  ['expired', 'Expire'],
])

export function endsApplication(to: string): boolean {
  return ENDING_VERBS.has(to)
}

const ENDS = 'This ends the application. It cannot be undone.'
const ENDS_WITH_LETTER =
  'This ends the application and makes the decision letter for the people on the project. It cannot be undone.'

export function moveConfirm(view: StaffApplicationView, to: MoveTarget): ConfirmStep | undefined {
  const board = hasBoardClassification(view.classification)
  const ending = ENDING_VERBS.get(to)
  if (ending !== undefined) {
    return {
      title: `${ending} ${view.number}?`,
      body: to === 'denied' && !board ? ENDS_WITH_LETTER : ENDS,
      confirmLabel: moveTask(to, board),
    }
  }
  if (to !== 'decided' || board) return undefined
  return {
    title: `Approve ${view.number}?`,
    body: "This records the town's approval and makes the decision letter.",
    confirmLabel: moveTask(to, board),
  }
}

export function MoveForm({
  view,
  to,
  label,
  variant,
  deciders = [],
}: {
  view: StaffApplicationView
  to: MoveTarget
  label: string
  variant: 'default' | 'outline' | 'destructive'
  deciders?: readonly PanelDecider[]
}) {
  return (
    <ActionForm
      action={transitionAction}
      submitLabel={label}
      variant={variant}
      compact
      confirm={moveConfirm(view, to)}
    >
      <input type="hidden" name="applicationId" value={view.id} />
      <input type="hidden" name="to" value={to} />
      <input type="hidden" name="expectedRowVersion" value={view.rowVersion} />
      <DeciderSelect deciders={deciders} />
      {to === 'denied' ? (
        <AreaField
          label="Reason for the denial"
          name="reason"
          hint="At least 10 characters. It is printed on the decision letter."
          minLength={10}
          maxLength={2000}
          required
        />
      ) : null}
    </ActionForm>
  )
}

function RenewForm({ view }: { view: StaffApplicationView }) {
  if (!isInForce(view.stage) || !view.permissions.canIssue) return null
  return (
    <details>
      <summary className="text-sm">Renew the permit</summary>
      <ActionForm action={renewAction} submitLabel="Renew permit">
        <input type="hidden" name="applicationId" value={view.id} />
        <TextField
          label="Renewed on"
          name="renewedOn"
          type="date"
          defaultValue={view.today}
          required
        />
      </ActionForm>
    </details>
  )
}

function offersSubstep(view: StaffApplicationView): boolean {
  return view.substeps.length > 0 && view.permissions.canManageWorkflow
}

function SubstepForm({ view }: { view: StaffApplicationView }) {
  if (!offersSubstep(view)) return null
  const options = view.substeps.map((s): [string, string] => [s.key, s.label])
  return (
    <ActionForm action={setSubstepAction} submitLabel="Set step">
      <input type="hidden" name="applicationId" value={view.id} />
      <input type="hidden" name="expectedRowVersion" value={view.rowVersion} />
      <SelectField
        label="Step"
        name="substep"
        defaultValue={view.substep ?? ''}
        options={view.substep === null ? [['', 'Not set'], ...options] : options}
      />
    </ActionForm>
  )
}

export function MoreActions({
  view,
  moves,
  endings = null,
}: {
  view: StaffApplicationView
  moves: MoveTarget[]
  endings?: ReactNode
}) {
  const renews = isInForce(view.stage) && view.permissions.canIssue
  if (moves.length === 0 && endings === null && !renews && !offersSubstep(view)) return null
  return (
    <details className="more-actions">
      <summary className="text-sm">More actions</summary>
      <div className="flex flex-col gap-3">
        <RenewForm view={view} />
        {moves.map((to) => (
          <MoveForm
            key={to}
            view={view}
            to={to}
            label={moveTask(to, hasBoardClassification(view.classification))}
            variant="destructive"
          />
        ))}
        {endings}
        <SubstepForm view={view} />
      </div>
    </details>
  )
}
