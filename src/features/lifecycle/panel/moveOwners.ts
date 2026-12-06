import type { ApplicationContext } from '@/features/applications/context'
import { boardOfApplication } from '@/features/boards/boardOf'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'

export const PANEL_FORMS = [
  'generic',
  'acceptance',
  'board_acceptance',
  'board_decision',
  'staff_decision',
  'issue',
  'certificate',
] as const

export type PanelForm = (typeof PANEL_FORMS)[number]

export type OwnedMove = 'board_acceptance' | 'issue' | 'staff_denial'

type CaseOf = ApplicationContext

function boardless(app: CaseOf): boolean {
  return boardOfApplication(app) === null
}

function staffDenies(t: LifecycleTransition, app: CaseOf, outcome: string | null): boolean {
  if (t.action.type !== 'staff_action' || !boardless(app)) return false
  return t.purpose === 'refuse' || (t.purpose === 'decide' && outcome === 'denied')
}

export function ownedMoveOf(
  t: LifecycleTransition,
  app: CaseOf,
  outcome: string | null,
): OwnedMove | null {
  if (t.purpose === 'accept' && t.action.type === 'body_vote') return 'board_acceptance'
  if (t.purpose === 'issue') return 'issue'
  return staffDenies(t, app, outcome) ? 'staff_denial' : null
}

export function panelFormOf(t: LifecycleTransition, app: CaseOf): PanelForm {
  if (t.action.type === 'completeness') return 'acceptance'
  if (t.purpose === 'accept' && t.action.type === 'body_vote') return 'board_acceptance'
  if (t.purpose === 'issue') return 'issue'
  if (t.purpose === 'decide' || (t.purpose === 'refuse' && boardless(app))) {
    if (t.action.type === 'body_vote') return 'board_decision'
    return t.action.type === 'staff_action' ? 'staff_decision' : 'generic'
  }
  const certifies = app.typeBody.workflow.closesOn === 'certificate_of_occupancy'
  return t.purpose === 'close' && certifies ? 'certificate' : 'generic'
}
