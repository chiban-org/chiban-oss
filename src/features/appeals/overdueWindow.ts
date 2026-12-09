import { and, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { afterCaseEvents } from '@/features/lifecycle/runner/afterEvents'
import { startRuleClock } from '@/features/lifecycle/runner/clockStep'
import { appendCaseEvents } from '@/features/lifecycle/store/events'
import type { AppealRoute } from '@/features/packs/schema'
import { ROUTE_OPENED_EVENT } from '@/features/packs/schema/lifecycle'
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
  const [opened] = await appendCaseEvents(
    tx,
    parent.case,
    [
      {
        key: ROUTE_OPENED_EVENT,
        effectiveOn: parent.windowStartsOn,
        source: 'reserved',
        sourceId: null,
      },
    ],
    run.now,
  )
  if (opened === undefined) return
  await startRuleClock(
    tx,
    {
      ref: parent.case,
      ruleKey,
      onDate: parent.windowStartsOn,
      startedByEventSeq: opened.seq,
      decisionFacts: {},
      now: run.now,
    },
    run.signal,
  )
  await tx
    .update(clocks)
    .set({ status: 'met', metOn: filedOn })
    .where(
      and(
        eq(clocks.caseKind, parent.case.kind),
        eq(clocks.caseId, parent.case.id),
        eq(clocks.ruleKey, ruleKey),
        inArray(clocks.status, ['running', 'overdue']),
      ),
    )
  await afterCaseEvents(tx, parent.case, [opened], null, run.signal, run.now)
}
