import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { shownOutcomeOf } from '@/features/applications/firedOutcomes'
import { applicationStatusOf } from '@/features/lifecycle/caseStatus'

const REFUSED_BY_LAW_LABEL = 'Refused by operation of law'

export async function portalStateLabel(db: DbOrTx, app: ApplicationContext): Promise<string> {
  const status = applicationStatusOf({ ...app, state: app.stateKey })
  if (app.lifecycleKey !== null || app.stateCategory !== 'closed_denied') return status.portalLabel
  const shown = await shownOutcomeOf(db, app.id)
  return shown?.result === 'refused' ? REFUSED_BY_LAW_LABEL : status.portalLabel
}
