import { eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { type AnyActor, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { meetingBoundSpec } from '@/features/clocks/meetingBound'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { movedClock } from '@/features/officeClosures/movedClock'
import { loadPack } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export async function moveOpenClocks(
  tx: Tx,
  actor: AnyActor,
  calendar: TownCalendar,
  today: CivilDate,
  signal: AbortSignal,
): Promise<string[]> {
  signal.throwIfAborted()
  const pack = loadPack()
  const open = await tx
    .select()
    .from(clocks)
    .where(inArray(clocks.status, ['running', 'overdue']))
  const movedIds: string[] = []
  for (const clock of open) {
    const rule = pack.rules.find(
      (candidate): candidate is ClockRule =>
        candidate.kind === 'clock' &&
        candidate.key === clock.ruleKey &&
        candidate.version === clock.ruleVersion,
    )
    if (rule === undefined || meetingBoundSpec(rule, pack) !== null) continue
    const move = movedClock(clock, rule, calendar, today)
    if (move === null) continue
    await tx.update(clocks).set(move).where(eq(clocks.id, clock.id))
    await writeAudit(
      tx,
      {
        actor: toAuditActor(actor),
        action: 'clock.office_closure',
        entityType: 'application',
        entityId: clock.applicationId,
        before: {
          computedDue: clock.computedDue,
          currentDue: clock.currentDue,
          status: clock.status,
        },
        after: {
          clockId: clock.id,
          ruleKey: clock.ruleKey,
          computedDue: move.computedDue,
          currentDue: move.currentDue,
          status: move.status,
        },
      },
      signal,
    )
    movedIds.push(clock.id)
  }
  return movedIds
}
