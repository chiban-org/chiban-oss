import type { ApplicationContext } from '@/features/applications/context'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { panelFormOf } from './moveOwners'

export const BOARD_DECISION_ROUTE =
  'Record the board decision from its hearing. That keeps the vote and sets the outcome.'
export const OPEN_HEARING_ROUTE = 'Schedule the hearing from the hearings panel. That opens it.'
export const CERTIFICATE_ROUTE =
  'Issue the certificate of occupancy from the inspections panel. That closes the case.'
export const INCOMPLETE_NOTICE_ROUTE =
  'Send the incomplete notice from the Completeness panel. That writes the letter and keeps the notice on the record.'
export const CERTIFICATION_ROUTE =
  'Record the certification request from the board panel. That keeps the request and its decision date.'

export function routedElsewhere(t: LifecycleTransition, app: ApplicationContext): string | null {
  if (t.purpose === 'open_hearing' || t.action.type === 'hearing') return OPEN_HEARING_ROUTE
  const form = panelFormOf(t, app)
  if (form === 'board_decision') return BOARD_DECISION_ROUTE
  if (form === 'certification') return CERTIFICATION_ROUTE
  if (form === 'incomplete_notice') return INCOMPLETE_NOTICE_ROUTE
  return form === 'certificate' ? CERTIFICATE_ROUTE : null
}
