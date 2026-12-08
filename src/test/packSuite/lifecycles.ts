import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '@/db/client'
import { caseHolds } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { type PinSection, renderPin } from '@/test/packSuite/pins'

function deciderLabel(decidedBy: DeciderRef): string {
  return decidedBy.kind === 'reserved' ? decidedBy.actor : decidedBy.kind
}

function releaseSourceWithoutId(source: string | null): string | null {
  if (source === null) return null
  const split = source.indexOf(':')
  const named = split === -1 ? '' : source.slice(split + 1)
  return z.uuid().safeParse(named).success ? source.slice(0, split) : source
}

async function holdsSection(db: Db, ref: CaseRef): Promise<PinSection> {
  const holds = await db
    .select()
    .from(caseHolds)
    .where(and(eq(caseHolds.caseKind, ref.kind), eq(caseHolds.caseId, ref.id)))
  return {
    title: 'Holds',
    rows: holds.map((h) => [
      h.holdKind,
      h.sourceKind,
      h.placedOn,
      h.releasedOn,
      releaseSourceWithoutId(h.releaseSource),
    ]),
  }
}

export async function lifecyclePinText(
  db: Db,
  ref: CaseRef,
  options: { holds?: boolean } = {},
): Promise<string> {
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
    ...(options.holds === true ? [await holdsSection(db, ref)] : []),
  ])
}
