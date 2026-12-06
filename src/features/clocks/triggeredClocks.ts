import { and, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { factsWithDeterminations } from '@/features/clocks/derivedFacts'
import {
  hearingDependentRulesForEvent,
  keysOnlyIfHearingScheduled,
  keysSatisfiedByInspection,
} from '@/features/clocks/ruleEngine'
import {
  clockStartedOn,
  createClock,
  markClockMet,
  meetIfHearingHeld,
} from '@/features/clocks/startClocks'
import { effectiveBindings } from '@/features/config/bindings'
import { electedHearing } from '@/features/hearings/electedHearing'
import { emitCaseEvent } from '@/features/lifecycle/events/caseEvents'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

export async function startHearingScheduledClocks(
  tx: Tx,
  applicationId: string,
  signal: AbortSignal,
  pack: Pack = loadPack(),
): Promise<void> {
  signal.throwIfAborted()
  if (keysOnlyIfHearingScheduled(pack.rules).length === 0) return
  const app = await loadApplicationContext(tx, applicationId, signal)
  const acceptedOn = app?.completedDate ?? null
  if (app === null || acceptedOn === null) return
  const facts = await factsWithDeterminations(tx, applicationId, app.facts)
  const bound = new Set(effectiveBindings(app.typeBody, pack))
  const rules = hearingDependentRulesForEvent(pack.rules, 'application_accepted', bound, facts)
  for (const rule of rules) {
    if (await clockStartedOn(tx, applicationId, rule.key, acceptedOn)) continue
    await createClock(
      tx,
      { applicationId, rule, facts, event: rule.startEvent, onDate: acceptedOn, pack },
      signal,
    )
  }
  const heldOn = (await electedHearing(tx, applicationId))?.firstHeldOn ?? null
  await meetIfHearingHeld(tx, applicationId, { rules, heldOn }, signal)
}

export async function supersedeHearingDependentClocks(
  tx: Tx,
  applicationId: string,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  const keys = keysOnlyIfHearingScheduled(loadPack().rules)
  if (keys.length === 0) return
  await tx
    .update(clocks)
    .set({ status: 'superseded', supersededReason: 'decided_without_hearing' })
    .where(
      and(
        clocksOfApplication(applicationId),
        inArray(clocks.status, ['running', 'overdue']),
        inArray(clocks.ruleKey, keys),
      ),
    )
}

export async function markHearingScheduledClocksMet(
  tx: Tx,
  applicationId: string,
  heldOn: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  for (const key of keysOnlyIfHearingScheduled(loadPack().rules)) {
    await markClockMet(tx, applicationId, key, heldOn, signal)
  }
}

export async function markInspectionClocksMet(
  tx: Tx,
  applicationId: string,
  recordedOn: CivilDate,
  result: 'passed' | 'failed',
  signal: AbortSignal,
): Promise<void> {
  for (const key of keysSatisfiedByInspection(loadPack().rules)) {
    await markClockMet(tx, applicationId, key, recordedOn, signal)
  }
  const app = await loadApplicationContext(tx, applicationId, signal)
  if (app?.lifecycleKey == null) return
  const events =
    result === 'passed' ? ['inspection_recorded', 'inspection_passed'] : ['inspection_recorded']
  for (const event of events) {
    await emitCaseEvent(tx, { kind: 'application', id: applicationId }, event, recordedOn, signal)
  }
}
