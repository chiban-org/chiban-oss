import { ActionForm } from '@/components/ActionForm'
import { DateField, TextField } from '@/components/staff/fields'
import type { CaseDetail } from '@/features/enforcement/caseDetail'
import type { CaseMove } from '@/features/enforcement/workPlanTypes'
import { caseMoveAction, closeCaseAction } from '../actions'
import { Hidden } from './Section'

export const MOVE_LABELS = {
  investigate: 'Start the investigation',
  clear: 'Record no violation',
  resolve: 'Resolve the case',
  close: 'Close the case',
} as const satisfies Record<CaseMove, string>

const MOVE_LABEL_OF = new Map<CaseMove, string>(Object.entries(MOVE_LABELS) as [CaseMove, string][])

type Variant = 'default' | 'outline' | 'destructive'

function CaseHidden({ detail, to }: { detail: CaseDetail; to: CaseMove }) {
  const { row } = detail.staff
  return (
    <>
      <Hidden name="caseId" value={row.id} />
      <Hidden name="expectedRowVersion" value={row.rowVersion} />
      <Hidden name="purpose" value={to} />
    </>
  )
}

export function MoveForm({
  detail,
  to,
  variant,
}: {
  detail: CaseDetail
  to: Exclude<CaseMove, 'close'>
  variant: Variant
}) {
  const ending = to === 'clear'
  return (
    <ActionForm
      action={caseMoveAction}
      submitLabel={MOVE_LABEL_OF.get(to) ?? to}
      variant={ending ? 'destructive' : variant}
      compact
      confirm={
        ending
          ? {
              title: `Record no violation for ${detail.staff.row.number}?`,
              body: 'The case ends with no violation found. After this it can only be closed.',
              confirmLabel: MOVE_LABELS.clear,
            }
          : undefined
      }
    >
      <CaseHidden detail={detail} to={to} />
    </ActionForm>
  )
}

export function CloseForm({ detail }: { detail: CaseDetail }) {
  const { row } = detail.staff
  return (
    <ActionForm
      action={closeCaseAction}
      submitLabel={MOVE_LABELS.close}
      variant="destructive"
      confirm={{
        title: 'Close this case?',
        body: 'The case is closed with your reason. A closed case cannot be moved to another status.',
        confirmLabel: MOVE_LABELS.close,
      }}
    >
      <Hidden name="caseId" value={row.id} />
      <Hidden name="expectedRowVersion" value={row.rowVersion} />
      <TextField label="Reason for closing" name="reason" required />
      <DateField label="Date closed" name="closedOn" today={detail.today} />
    </ActionForm>
  )
}

export function CaseMoreActions({
  detail,
  moves,
  note = null,
}: {
  detail: CaseDetail
  moves: readonly CaseMove[]
  note?: string | null
}) {
  const held = note === null ? null : <p className="m-0 text-sm text-muted-foreground">{note}</p>
  if (moves.length === 0) return held
  return (
    <>
      {held}
      <details className="more-actions">
        <summary className="text-sm">More actions</summary>
        <div className="flex flex-col gap-3">
          {moves.map((to) =>
            to === 'close' ? (
              <details key={to}>
                <summary className="text-sm">{MOVE_LABELS.close}</summary>
                <CloseForm detail={detail} />
              </details>
            ) : (
              <MoveForm key={to} detail={detail} to={to} variant="outline" />
            ),
          )}
        </div>
      </details>
    </>
  )
}
