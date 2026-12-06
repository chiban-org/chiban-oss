import { MoveForm } from '@/components/lifecycle/MoveForm'
import type { CasePanelView } from '@/features/lifecycle/panel/casePanelView'
import { formatCivilDate } from '@/lib/formatDate'
import type { ActionResult } from '@/server/actionRunner'

export function CasePanel({
  panel,
  action,
}: {
  panel: CasePanelView
  action: (formData: FormData) => Promise<ActionResult>
}) {
  return (
    <section aria-label="Case moves" id="case-moves">
      <h2>{panel.state.label}</h2>
      {panel.substep === null ? null : <p>{panel.substep.label}</p>}
      {panel.holds.length === 0 ? null : (
        <ul aria-label="Holds">
          {panel.holds.map((h) => (
            <li key={`${h.kind}-${h.placedOn}`}>
              {h.label}, since {formatCivilDate(h.placedOn)}
            </li>
          ))}
        </ul>
      )}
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
      {panel.moves.map((move) => (
        <section key={move.transitionKey} aria-label={move.label}>
          <h3>{move.label}</h3>
          {move.hints.map((hint) => (
            <p key={hint}>{hint}</p>
          ))}
          <MoveForm
            applicationId={panel.ref.id}
            rowVersion={panel.rowVersion}
            move={move}
            action={action}
          />
        </section>
      ))}
    </section>
  )
}
