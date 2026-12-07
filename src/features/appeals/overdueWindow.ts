import type { Tx } from '@/db/client'
import { markClockMet } from '@/features/clocks/startClocks'
import { startRuleClock } from '@/features/lifecycle/runner/clockStep'
import { maxEventSeq } from '@/features/lifecycle/store/events'
import type { AppealRoute } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import type { LockedParent } from './openParent'

export async function startOverdueWindow(
  tx: Tx,
  opening: { parent: LockedParent; route: AppealRoute; filedOn: CivilDate },
  run: { signal: AbortSignal; now: Date },
): Promise<void> {
  const { parent, route, filedOn } = opening
  const ruleKey = route.windowRuleKey
  if (parent.windowStartsOn === null || ruleKey === null) return
  await startRuleClock(
    tx,
    {
      ref: parent.case,
      ruleKey,
      onDate: parent.windowStartsOn,
      startedByEventSeq: await maxEventSeq(tx, parent.case),
      decisionFacts: {},
      now: run.now,
    },
    run.signal,
  )
  if (parent.case.kind === 'application') {
    await markClockMet(tx, parent.case.id, ruleKey, filedOn, run.signal)
  }
}
