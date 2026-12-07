import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { createClock } from '@/features/clocks/createClock'
import { factsWithDeterminations } from '@/features/clocks/derivedFacts'
import { REVIEW_RECORDED, type RecurringClockRule } from '@/features/clocks/recurrenceRule'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

export {
  isRecurring,
  nextPeriodDue,
  nextPeriodRule,
  REVIEW_RECORDED,
  type RecurringClockRule,
  timedRule,
} from '@/features/clocks/recurrenceRule'

export async function startNextPeriod(
  tx: Tx,
  input: { applicationId: string; rule: RecurringClockRule; from: CivilDate },
  signal: AbortSignal,
): Promise<string> {
  const app = await loadApplicationContext(tx, input.applicationId, signal)
  if (app === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no application to restart a period')
  return await createClock(
    tx,
    {
      owner: { kind: 'application', id: input.applicationId },
      rule: input.rule,
      facts: await factsWithDeterminations(tx, input.applicationId, app.facts),
      event: 'permit_issued',
      recordedEvent: REVIEW_RECORDED,
      onDate: input.from,
      pack: loadPack(),
    },
    signal,
  )
}
