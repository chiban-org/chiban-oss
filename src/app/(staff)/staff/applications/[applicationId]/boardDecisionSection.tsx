import Link from 'next/link'
import { ActionForm } from '@/components/ActionForm'
import { SelectField, TextField } from '@/components/staff/fields'
import { type ApplicationStage, isInForce } from '@/features/applications/applicationStage'
import { certificationOptions, requestToGoverningBody } from '@/features/boards/certificationWords'
import type { BoardPanelData } from '@/features/boards/panelData'
import type { ApplicationHearingsPanel } from '@/features/hearings/applicationPanel'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'
import { certificationAction, finalApprovalAction } from '../../boards/actions'
import { NoHearingDecision } from './noHearingDecision'

function approved(stage: ApplicationStage): boolean {
  const { category, entered } = stage
  return (
    category === 'decided' ||
    category === 'active' ||
    category === 'closed_approved' ||
    (category === 'closed_other' && entered === 'expire')
  )
}

function awaitingFinalApproval(stage: ApplicationStage): boolean {
  return stage.category === 'decided' || isInForce(stage)
}

export function showsExercise(data: BoardPanelData): boolean {
  if (!data.hasExercise) return false
  return data.exerciseText === null ? awaitingFinalApproval(data.stage) : approved(data.stage)
}

export function DecisionSection({ data }: { data: BoardPanelData }) {
  const exercise = showsExercise(data)
  if (!data.certification.offered && data.certification.history.length === 0 && !exercise)
    return null
  return (
    <section aria-label="Decision follow-up">
      <h3>Decision follow-up</h3>
      {data.certification.history.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {data.canRecord && data.certification.offered ? (
        <details>
          <summary>{requestToGoverningBody()}</summary>
          <ActionForm action={certificationAction} submitLabel="Record" className="max-w-md">
            <input type="hidden" name="applicationId" value={data.applicationId} />
            <TextField
              label="Date requested"
              name="requestedOn"
              type="date"
              defaultValue={data.today}
              required
            />
            <SelectField label="Outcome" name="outcome" options={certificationOptions()} />
            <TextField label="Date decided, if certified" name="decidedOn" type="date" />
          </ActionForm>
        </details>
      ) : null}
      {exercise ? (
        <>
          <p>
            {data.exerciseText === null
              ? 'The deadline to exercise the approval starts when final approval is recorded.'
              : `The approval must be exercised by ${data.exerciseText}.`}
          </p>
          {data.canRecord && data.exerciseText === null && awaitingFinalApproval(data.stage) ? (
            <ActionForm
              action={finalApprovalAction}
              submitLabel="Record final approval"
              className="max-w-md"
            >
              <input type="hidden" name="applicationId" value={data.applicationId} />
              <TextField
                label="Date of final approval"
                name="finalOn"
                type="date"
                defaultValue={data.today}
                required
              />
            </ActionForm>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

function heldHearingsOf(
  hearings: ApplicationHearingsPanel | null,
  move: PanelMove,
): { value: string; label: string }[] {
  if (hearings === null) return move.fields.find((f) => f.key === 'hearing_id')?.options ?? []
  return hearings.hearings.filter((h) => h.held).map((h) => ({ value: h.id, label: h.text }))
}

export function BoardDecisionForm({
  hearings,
  move,
}: {
  hearings: ApplicationHearingsPanel | null
  move: PanelMove
}) {
  if (hearings?.noHearing) {
    return <NoHearingDecision applicationId={hearings.applicationId} form={hearings.noHearing} />
  }
  const held = heldHearingsOf(hearings, move)
  if (held.length === 0) return <p>Hold the hearing before recording the decision.</p>
  return (
    <ul className="list-none p-0">
      {held.map((h) => (
        <li key={h.value}>
          <Link
            href={`/staff/boards/hearings/${h.value}`}
          >{`Record the decision from the hearing: ${h.label}`}</Link>
        </li>
      ))}
    </ul>
  )
}
