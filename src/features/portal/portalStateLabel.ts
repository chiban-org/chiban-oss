import type { DbOrTx } from '@/db/client'
import { shownOutcomeOf } from '@/features/applications/firedOutcomes'
import { stateLabel } from '@/features/applications/stateLabel'
import type { CoreState } from '@/features/applications/states'

const REFUSED_BY_LAW_LABEL = 'Refused by operation of law'
export const FINAL_BY_LAW_LABEL = 'Became final by operation of law'

export async function portalStateLabel(
  db: DbOrTx,
  applicationId: string,
  state: CoreState,
): Promise<string> {
  if (state !== 'denied' && state !== 'decided') return stateLabel(state)
  const shown = await shownOutcomeOf(db, applicationId)
  if (shown?.result === 'recommendation_final') return FINAL_BY_LAW_LABEL
  if (state === 'denied' && shown?.result === 'refused') return REFUSED_BY_LAW_LABEL
  return stateLabel(state)
}
