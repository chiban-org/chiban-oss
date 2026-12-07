import {
  hostedMoves,
  type MoveHost,
  type PlanActionKind,
  type WorkPlan,
} from '@/features/applications/plan/planTypes'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'

const FORM_ACTIONS: ReadonlyMap<string, PlanActionKind> = new Map([
  ['certificate', 'issue_certificate'],
  ['acceptance', 'mark_complete'],
])

function rowKinds(plan: WorkPlan): Set<PlanActionKind> {
  const rows = plan.groups.flatMap((g) => g.rows).filter((r) => !r.done)
  return new Set(rows.flatMap((r) => (r.action === null ? [] : [r.action.kind])))
}

export function moveHosts(plan: WorkPlan): (move: PanelMove) => MoveHost | null {
  const keys = hostedMoves(plan)
  const nowKinds = new Set(
    [plan.now?.action ?? null, ...(plan.now?.secondary ?? [])].flatMap((a) =>
      a === null ? [] : [a.kind],
    ),
  )
  const rows = rowKinds(plan)
  return (move) => {
    const byKey = keys.get(move.transitionKey)
    if (byKey !== undefined) return byKey
    const kind = FORM_ACTIONS.get(move.form)
    if (kind === undefined) return null
    if (nowKinds.has(kind)) return 'do-this-now'
    return rows.has(kind) ? 'requirements' : null
  }
}

export function MovePointer({ host }: { host: MoveHost }) {
  if (host === 'more-actions') return <p>Record this under More actions.</p>
  const anchor = host === 'do-this-now' ? 'Do this now' : 'Requirements'
  return (
    <p>
      <a href={`#${host}`}>{`Record this from ${anchor}.`}</a>
    </p>
  )
}
