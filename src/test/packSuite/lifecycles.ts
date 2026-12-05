import type { Db } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { renderPin } from '@/test/packSuite/pins'

function deciderLabel(decidedBy: DeciderRef): string {
  return decidedBy.kind === 'reserved' ? decidedBy.actor : decidedBy.kind
}

export async function lifecyclePinText(db: Db, ref: CaseRef): Promise<string> {
  const transitions = await caseTransitionsFor(db, ref)
  const events = await caseEventsFor(db, ref)
  const clocks = await clocksForCase(db, ref)
  return renderPin([
    {
      title: 'Transitions',
      ordered: true,
      rows: transitions.map((t) => [
        t.transitionKey,
        t.fromState,
        t.toState,
        t.outcome,
        t.stepType,
        t.effectiveOn,
        deciderLabel(t.decidedBy as DeciderRef),
      ]),
    },
    {
      title: 'Events',
      ordered: true,
      rows: events.map((e) => [e.key, e.effectiveOn, e.source]),
    },
    {
      title: 'Clocks',
      rows: clocks.map((c) => [
        c.ruleKey,
        c.startDate,
        c.computedDue,
        c.rolledFrom,
        c.currentDue,
        c.status,
        c.metOn,
      ]),
    },
  ])
}
