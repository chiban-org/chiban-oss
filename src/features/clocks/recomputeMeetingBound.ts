import { asc, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clockAdjustments, clocks } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { boardMeetingCalendar } from '@/features/boards/calendar'
import { countedLengthOf } from '@/features/clocks/clockDue'
import { clockApplicationId } from '@/features/clocks/clockOwner'
import { factsWithDeterminations } from '@/features/clocks/derivedFacts'
import { meetingBoundSpec } from '@/features/clocks/meetingBound'
import { meetingBoundTiming } from '@/features/clocks/meetingBoundTiming'
import { effectiveNoticeLeadDays } from '@/features/clocks/noticeLead'
import { replacementStart } from '@/features/clocks/replacementStart'
import { createClock } from '@/features/clocks/startClocks'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { BoardKind, ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export const MEETING_CALENDAR_CHANGED = 'meeting_calendar_changed'

async function carryAdjustments(tx: Tx, fromClockId: string, toClockId: string): Promise<void> {
  const recorded = await tx
    .select()
    .from(clockAdjustments)
    .where(eq(clockAdjustments.clockId, fromClockId))
    .orderBy(asc(clockAdjustments.createdAt))
  if (recorded.length === 0) return
  await tx.insert(clockAdjustments).values(
    recorded.map(({ id: _id, clockId: _clockId, ...rest }) => ({
      ...rest,
      clockId: toClockId,
    })),
  )
  const governing = recorded.flatMap((a) => (a.newDue === null ? [] : [a.newDue])).at(-1)
  if (governing !== undefined) {
    await tx.update(clocks).set({ currentDue: governing }).where(eq(clocks.id, toClockId))
  }
}

export async function recomputeMeetingBoundClocks(
  tx: Tx,
  boardKind: BoardKind,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  const pack = loadPack()
  const live = await tx
    .select()
    .from(clocks)
    .where(inArray(clocks.status, ['running', 'overdue']))
  const calendar = boardMeetingCalendar(tx)
  for (const clock of live) {
    const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
    if (rule.kind !== 'clock') continue
    const spec = meetingBoundSpec(rule, pack)
    const counted = countedLengthOf(clock)
    if (spec === null || spec.boardKind !== boardKind || counted === null) continue
    const app = await loadApplicationContext(tx, clockApplicationId(clock), signal)
    if (app === null) continue
    const facts = await factsWithDeterminations(tx, clockApplicationId(clock), app.facts)
    const timing = await meetingBoundTiming(
      {
        rule,
        length: { ...counted, source: clock.source, packDefault: counted.value },
        onDate: clock.startDate as CivilDate,
        pack,
        calendar,
        noticeLeadDays: await effectiveNoticeLeadDays(
          tx,
          rule,
          facts,
          pack,
          signal,
          clockApplicationId(clock),
          clock.startDate as CivilDate,
        ),
      },
      signal,
    )
    if (timing === null || timing.due === clock.computedDue) continue
    const freshId = await createClock(
      tx,
      {
        owner: { kind: 'application', id: clockApplicationId(clock) },
        rule,
        facts,
        event: clock.startEvent,
        onDate: clock.startDate as CivilDate,
        pack,
        calendar,
        ...(await replacementStart(tx, clock, signal)),
      },
      signal,
    )
    await carryAdjustments(tx, clock.id, freshId)
    await tx
      .update(clocks)
      .set({
        status: 'superseded',
        supersededBy: freshId,
        supersededReason: MEETING_CALENDAR_CHANGED,
      })
      .where(eq(clocks.id, clock.id))
  }
}
