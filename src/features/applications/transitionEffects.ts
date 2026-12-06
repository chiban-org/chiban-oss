import type { Tx } from '@/db/client'
import { CLOSURES_REVOKING_APPROVAL } from '@/features/applications/closureReasons'
import type { ApplicationContext } from '@/features/applications/context'
import { type CoreState, TERMINAL_STATES } from '@/features/applications/states'
import { followUpRuleKeys } from '@/features/clocks/followUpKeys'
import { startClocksFor, stopRunningClocks } from '@/features/clocks/startClocks'
import { supersedeHearingDependentClocks } from '@/features/clocks/triggeredClocks'
import { markDecisionClocksMet } from '@/features/decisions/decisionClocks'
import { cancelOpenInspections } from '@/features/inspections/permitStateEffect'
import {
  assessForTransition,
  INSPECTION_CANCEL_REASON,
} from '@/features/lifecycle/kinds/applicationEffects'
import { restoreReviewPeriodOnReinstatement } from '@/features/permitReview/nextPeriod'
import type { CivilDate } from '@/types/civilDate'

function followUpsSurvive(to: CoreState, closureReason: string | undefined): boolean {
  if (to !== 'closed') return false
  return closureReason === undefined || !CLOSURES_REVOKING_APPROVAL.includes(closureReason)
}

export async function runTransitionEffects(
  tx: Tx,
  app: ApplicationContext,
  to: CoreState,
  today: CivilDate,
  signal: AbortSignal,
  closureReason?: string,
): Promise<void> {
  if (to === 'submitted') await startClocksFor(tx, app.id, 'application_received', today, signal)
  const issuedDirectly = to === 'issued' && app.state === 'submitted'
  if (to === 'decided' || to === 'denied' || issuedDirectly) {
    await markDecisionClocksMet(tx, app.id, today, signal)
    await supersedeHearingDependentClocks(tx, app.id, signal)
  }
  if (to === 'issued' && app.state !== 'suspended') {
    await startClocksFor(tx, app.id, 'permit_issued', today, signal)
  }
  if (to === 'issued' && app.state === 'suspended') {
    await restoreReviewPeriodOnReinstatement(tx, app.id, signal)
  }
  if (TERMINAL_STATES.includes(to)) {
    const keep = followUpsSurvive(to, closureReason) ? followUpRuleKeys() : []
    await stopRunningClocks(tx, app.id, signal, keep)
  }
  const inspectionReason = INSPECTION_CANCEL_REASON[to]
  if (inspectionReason !== undefined) {
    await cancelOpenInspections(tx, app.id, inspectionReason, signal)
  }
}

export { assessForTransition, INSPECTION_CANCEL_REASON }
