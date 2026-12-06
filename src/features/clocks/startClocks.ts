import { and, eq, inArray, ne, notInArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications, clocks } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { boardMeetingCalendar, type MeetingCalendar } from '@/features/boards/calendar'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { createClock } from '@/features/clocks/createClock'
import { ONCE_PER_CASE_EVENTS } from '@/features/clocks/oncePerCase'
import {
  eventMovesClocks,
  hearingDependentRulesForEvent,
  keysCancelledBy,
  keysOnlyIfHearingScheduled,
  rulesForEvent,
} from '@/features/clocks/ruleEngine'
import { type DecisionFacts, startFactsFor } from '@/features/clocks/startFacts'
import { effectiveBindings } from '@/features/config/bindings'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { electedHearing } from '@/features/hearings/electedHearing'
import { emitCaseEvent } from '@/features/lifecycle/events/caseEvents'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { ClockRule, StartEvent } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

function deliveryDueKeys(pack: Pack): ReadonlySet<string> {
  return new Set(pack.rules.flatMap((r) => (r.kind === 'decision_delivery' ? [r.dueRuleKey] : [])))
}

export async function clockStartedOn(
  tx: Tx,
  applicationId: string,
  ruleKey: string,
  startDate: CivilDate,
): Promise<boolean> {
  const [found] = await tx
    .select({ id: clocks.id })
    .from(clocks)
    .where(
      and(
        clocksOfApplication(applicationId),
        eq(clocks.ruleKey, ruleKey),
        eq(clocks.startDate, startDate),
        ne(clocks.status, 'superseded'),
      ),
    )
    .limit(1)
  return found !== undefined
}

export async function startClocksFor(
  tx: Tx,
  applicationId: string,
  event: StartEvent,
  onDate: CivilDate,
  signal: AbortSignal,
  pack: Pack = loadPack(),
  calendar: MeetingCalendar = boardMeetingCalendar(tx),
  decisionFacts: DecisionFacts = {},
): Promise<void> {
  signal.throwIfAborted()
  const app = await loadApplicationContext(tx, applicationId, signal)
  if (app === null) return
  if (app.lifecycleKey !== null) {
    await emitCaseEvent(tx, { kind: 'application', id: applicationId }, event, onDate, signal, {
      decisionFacts,
    })
    return
  }
  const facts = await startFactsFor(tx, app, pack, decisionFacts)
  const bound = new Set(effectiveBindings(app.typeBody, pack))
  await cancelClocksFor(tx, applicationId, { event, facts }, pack)
  const hearing = await hearingDependentStart(tx, applicationId, { pack, event, bound, facts })
  const rules = [...rulesForEvent(pack.rules, event, bound, facts), ...hearing.rules]
  const started = ONCE_PER_CASE_EVENTS.includes(event)
    ? ne(clocks.status, 'superseded')
    : eq(clocks.status, 'running')
  const existing = await tx
    .select({ ruleKey: clocks.ruleKey })
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), started))
  const existingKeys = new Set(existing.map((c) => c.ruleKey))
  const perSource = deliveryDueKeys(pack)
  const townCalendar = await loadTownCalendar(tx, signal)
  for (const rule of rules) {
    if (perSource.has(rule.key)) {
      if (await clockStartedOn(tx, applicationId, rule.key, onDate)) continue
    } else if (existingKeys.has(rule.key)) continue
    await createClock(
      tx,
      { applicationId, rule, facts, event, onDate, pack, calendar, townCalendar },
      signal,
    )
  }
  await meetIfHearingHeld(tx, applicationId, hearing, signal)
}

interface HearingDependentStart {
  rules: ClockRule[]
  heldOn: CivilDate | null
}

async function hearingDependentStart(
  tx: Tx,
  applicationId: string,
  s: { pack: Pack; event: StartEvent; bound: ReadonlySet<string>; facts: ProjectFacts },
): Promise<HearingDependentStart> {
  if (keysOnlyIfHearingScheduled(s.pack.rules).length === 0) return { rules: [], heldOn: null }
  const elected = await electedHearing(tx, applicationId)
  if (elected === null) return { rules: [], heldOn: null }
  return {
    rules: hearingDependentRulesForEvent(s.pack.rules, s.event, s.bound, s.facts),
    heldOn: elected.firstHeldOn,
  }
}

export async function meetIfHearingHeld(
  tx: Tx,
  applicationId: string,
  hearing: HearingDependentStart,
  signal: AbortSignal,
): Promise<void> {
  if (hearing.heldOn === null) return
  for (const rule of hearing.rules) {
    await markClockMet(tx, applicationId, rule.key, hearing.heldOn, signal)
  }
}

async function isPinned(tx: Tx, applicationId: string): Promise<boolean> {
  const [row] = await tx
    .select({ key: applications.lifecycleKey })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row?.key != null
}

export async function startClocksWhenPackUses(
  tx: Tx,
  applicationId: string,
  event: StartEvent,
  onDate: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  const pack = loadPack()
  const mayPin = (pack.lifecycles ?? []).length > 0
  if (!eventMovesClocks(pack.rules, event) && !(mayPin && (await isPinned(tx, applicationId)))) {
    return
  }
  await startClocksFor(tx, applicationId, event, onDate, signal, pack)
}

async function cancelClocksFor(
  tx: Tx,
  applicationId: string,
  on: { event: StartEvent; facts: ProjectFacts },
  pack: Pack,
): Promise<void> {
  const cancelledKeys = keysCancelledBy(pack.rules, on.event, on.facts)
  if (cancelledKeys.length === 0) return
  await tx
    .update(clocks)
    .set({ status: 'superseded', supersededReason: 'cancelled_by_event' })
    .where(
      and(
        clocksOfApplication(applicationId),
        inArray(clocks.status, ['running', 'overdue']),
        inArray(clocks.ruleKey, cancelledKeys),
      ),
    )
}

export async function stopRunningClocks(
  tx: Tx,
  applicationId: string,
  signal: AbortSignal,
  keep: readonly string[] = [],
): Promise<void> {
  signal.throwIfAborted()
  const open = and(
    clocksOfApplication(applicationId),
    inArray(clocks.status, ['running', 'overdue']),
  )
  await tx
    .update(clocks)
    .set({ status: 'stopped' })
    .where(keep.length === 0 ? open : and(open, notInArray(clocks.ruleKey, [...keep])))
}

export async function markClockMet(
  tx: Tx,
  applicationId: string,
  ruleKey: string | null,
  onDate: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  if (ruleKey === null) return
  await tx
    .update(clocks)
    .set({ status: 'met', metOn: onDate })
    .where(
      and(
        clocksOfApplication(applicationId),
        eq(clocks.ruleKey, ruleKey),
        inArray(clocks.status, ['running', 'overdue']),
      ),
    )
}

export { createClock, type NewClockInput, resolveClockLength } from '@/features/clocks/createClock'
