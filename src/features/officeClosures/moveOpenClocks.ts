import { eq, inArray } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { type AnyActor, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { meetingBoundSpec } from '@/features/clocks/meetingBound'
import { capAtStated, statedCap } from '@/features/lifecycle/clocks/payloadLength'
import { type ClosureCalendars, movedClock } from '@/features/officeClosures/movedClock'
import { moveReceiptNoticeItems } from '@/features/officeClosures/moveNoticeItems'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

export async function moveOpenClocks(
  tx: Tx,
  actor: AnyActor,
  calendars: ClosureCalendars,
  today: CivilDate,
  signal: AbortSignal,
  closedOn?: CivilDate,
): Promise<string[]> {
  signal.throwIfAborted()
  const pack = loadPack()
  const open = await tx
    .select()
    .from(clocks)
    .where(inArray(clocks.status, ['running', 'overdue']))
    .for('update')
  const movedIds: string[] = []
  for (const clock of open) {
    const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
    if (rule.kind !== 'clock') {
      throw new AppError(
        ErrorIds.PACK_UNKNOWN_RULE,
        'A stored clock names a rule that is not a clock',
        {
          ruleKey: clock.ruleKey,
        },
      )
    }
    if (clock.currentDue === null || meetingBoundSpec(rule, pack) !== null) continue
    const moved = movedClock(clock, rule, calendars, today)
    if (moved === null) continue
    const move = capAtStated(moved, await statedCap(tx, rule, clock), {
      currentDue: clock.currentDue as CivilDate,
      overdue: clock.status === 'overdue',
      today,
    })
    await tx.update(clocks).set(move).where(eq(clocks.id, clock.id))
    await writeAudit(
      tx,
      {
        actor: toAuditActor(actor),
        action: 'clock.office_closure',
        entityType: clock.caseKind,
        entityId: clock.caseId,
        before: {
          computedDue: clock.computedDue,
          currentDue: clock.currentDue,
          status: clock.status,
        },
        after: {
          clockId: clock.id,
          ruleKey: clock.ruleKey,
          closedOn: closedOn ?? null,
          computedDue: move.computedDue,
          currentDue: move.currentDue,
          status: move.status,
        },
      },
      signal,
    )
    if (clock.caseKind === 'application') {
      await moveReceiptNoticeItems(
        tx,
        actor,
        {
          applicationId: clock.caseId,
          leadRuleKey: clock.ruleKey,
          from: clock.computedDue as CivilDate,
          to: move.computedDue,
          closedOn,
        },
        signal,
      )
    }
    movedIds.push(clock.id)
  }
  return movedIds
}
