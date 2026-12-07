import type { ApplicationContext } from '@/features/applications/context'
import { boardAcceptanceStep } from '@/features/boards/acceptanceStep'
import { boardOfApplication } from '@/features/boards/boardOf'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'

export const PANEL_FORMS = [
  'generic',
  'acceptance',
  'board_acceptance',
  'board_decision',
  'staff_decision',
  'certificate',
  'certification',
  'hearing',
  'incomplete_notice',
] as const

export type PanelForm = (typeof PANEL_FORMS)[number]

export type OwnedMove = 'board_acceptance' | 'issue' | 'staff_denial' | 'staff_approval'

type CaseOf = ApplicationContext

function boardless(app: CaseOf): boolean {
  return boardOfApplication(app) === null
}

function boardIntakeVote(t: LifecycleTransition, app: CaseOf): boolean {
  if (t.purpose === 'accept') return t.action.type === 'body_vote'
  return t.purpose === 'refuse' && boardAcceptanceStep(app) === 'board_vote'
}

const APPROVALS: readonly (string | null)[] = ['approved', 'approved_with_conditions']

function staffDecision(
  t: LifecycleTransition,
  app: CaseOf,
  outcome: string | null,
): OwnedMove | null {
  if (t.action.type !== 'staff_action' || !boardless(app)) return null
  if (t.purpose === 'refuse' || (t.purpose === 'decide' && outcome === 'denied')) {
    return 'staff_denial'
  }
  return t.purpose === 'decide' && APPROVALS.includes(outcome) ? 'staff_approval' : null
}

export function ownedMoveOf(
  t: LifecycleTransition,
  app: CaseOf,
  outcome: string | null,
): OwnedMove | null {
  if (boardIntakeVote(t, app)) return 'board_acceptance'
  if (t.purpose === 'issue') return 'issue'
  return staffDecision(t, app, outcome)
}

export function panelFormOf(t: LifecycleTransition, app: CaseOf): PanelForm {
  if (t.action.type === 'completeness') return 'acceptance'
  if (t.purpose === 'notify_incomplete') return 'incomplete_notice'
  if (boardIntakeVote(t, app)) return 'board_acceptance'
  if (t.purpose === 'request_certification') return 'certification'
  if (t.purpose === 'open_hearing' || t.action.type === 'hearing') return 'hearing'
  if (t.purpose === 'decide') {
    if (t.action.type === 'body_vote') return 'board_decision'
    return t.action.type === 'staff_action' ? 'staff_decision' : 'generic'
  }
  const certifies = app.typeBody.workflow.closesOn === 'certificate_of_occupancy'
  return t.purpose === 'close' && certifies ? 'certificate' : 'generic'
}
