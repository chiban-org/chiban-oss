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
  decisionFacts: DecisionFacts = {},
): Promise<void> {
  signal.throwIfAborted()
  await emitCaseEvent(tx, { kind: 'application', id: applicationId }, event, onDate, signal, {
    decisionFacts,
  })
}

export interface HearingDependentStart {
  rules: ClockRule[]
  heldOn: CivilDate | null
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

export async function startClocksWhenPackUses(
  tx: Tx,
  applicationId: string,
  event: StartEvent,
  onDate: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  const pack = loadPack()
  const mayPin = (pack.lifecycles ?? []).length > 0
  if (!eventMovesClocks(pack.rules, event) && !mayPin) return
  await startClocksFor(tx, applicationId, event, onDate, signal)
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
