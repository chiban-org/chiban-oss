import type { ReactNode } from 'react'
import { MoveForm } from '@/components/lifecycle/MoveForm'
import { dueText } from '@/features/clocks/clockDue'
import type { CasePanelView } from '@/features/lifecycle/panel/casePanelView'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'
import { formatCivilDate } from '@/lib/formatDate'
import type { ActionResult } from '@/server/actionRunner'

function DefaultMoveBody({
  panel,
  move,
  action,
}: {
  panel: CasePanelView
  move: PanelMove
  action: (formData: FormData) => Promise<ActionResult>
}) {
  if (move.ownedBy !== undefined) return <p>{move.ownedBy}</p>
  return (
    <MoveForm
      applicationId={panel.ref.id}
      owner={panel.ref}
      rowVersion={panel.rowVersion}
      move={move}
      action={action}
    />
  )
}

function PanelClocks({ panel }: { panel: CasePanelView }) {
  if (panel.ref.kind === 'application' || panel.clocks.length === 0) return null
  return (
    <ul aria-label="Clocks">
      {panel.clocks.map((c) => (
        <li key={`${c.label}-${c.due ?? c.target ?? 'none'}`}>
          {`${c.label}: ${dueText({ currentDue: c.due, targetDue: c.target }, formatCivilDate)}`}
        </li>
      ))}
    </ul>
  )
}

export function CasePanel({
  panel,
  action,
  renderForm,
  ownPage = false,
}: {
  panel: CasePanelView
  action: (formData: FormData) => Promise<ActionResult>
  renderForm?: (move: PanelMove) => ReactNode
  ownPage?: boolean
}) {
  const moves = ownPage ? panel.moves.filter((m) => m.ownedBy === undefined) : panel.moves
  return (
    <section aria-label="Case moves" id="case-moves">
      <h2>{panel.state.localName ?? panel.state.label}</h2>
      {panel.substep === null ? null : <p>{panel.substep.label}</p>}
      {panel.authority === undefined ? null : <p>{`Decided by ${panel.authority.label}`}</p>}
      {panel.holds.length === 0 ? null : (
        <ul aria-label="Holds">
          {panel.holds.map((h) => (
            <li key={`${h.kind}-${h.placedOn}`}>
              {h.label}, since {formatCivilDate(h.placedOn)}
            </li>
          ))}
        </ul>
      )}
      <PanelClocks panel={panel} />
      {panel.links.length === 0 ? null : (
        <ul aria-label="Linked cases">
          {panel.links.map((l) => (
            <li key={l.text}>{l.text}</li>
          ))}
        </ul>
      )}
      {panel.history.length === 0 ? null : (
        <ol aria-label="History">
          {panel.history.map((h) => (
            <li key={h.id}>{h.text}</li>
          ))}
        </ol>
      )}
      {moves.map((move) => (
        <section key={move.transitionKey} aria-label={move.label}>
          <h3>{move.label}</h3>
          {move.hints.map((hint) => (
            <p key={hint}>{hint}</p>
          ))}
          {renderForm === undefined ? (
            <DefaultMoveBody panel={panel} move={move} action={action} />
          ) : (
            renderForm(move)
          )}
        </section>
      ))}
    </section>
  )
}
