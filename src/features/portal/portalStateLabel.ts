import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { shownOutcomeOf } from '@/features/applications/firedOutcomes'
import { stateLabel } from '@/features/applications/stateLabel'
import { applicationStatusOf } from '@/features/lifecycle/caseStatus'

const REFUSED_BY_LAW_LABEL = 'Refused by operation of law'
export const FINAL_BY_LAW_LABEL = 'Became final by operation of law'

export async function portalStateLabel(db: DbOrTx, app: ApplicationContext): Promise<string> {
  const status = applicationStatusOf({ ...app, state: app.stateKey })
  if (status.core === null) return status.portalLabel
  const { core } = status
  if (core !== 'denied' && core !== 'decided') return stateLabel(core)
  const shown = await shownOutcomeOf(db, app.id)
  if (shown?.result === 'recommendation_final') return FINAL_BY_LAW_LABEL
  if (core === 'denied' && shown?.result === 'refused') return REFUSED_BY_LAW_LABEL
  return stateLabel(core)
}
