import { and, eq, inArray, isNotNull, isNull, notInArray } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import {
  cureNotices,
  enforcementOrders,
  orderCourtSteps,
  orderServiceRecipients,
  rtkRequests,
} from '@/db/schema'
import { type AnyActor, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { redateOpenCitationResponses } from '@/features/citations/closureRedate'
import { computeSubjectDue, type SubjectDue } from '@/features/clocks/subjectDue'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { NOT_LIVE_ORDER } from '@/features/enforcement/workPlanInput'
import { loadPack, type Pack, ruleByKey } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'

function movedWith(due: SubjectDue, calendar: TownCalendar, pack: Pack): SubjectDue | null {
  const rule = ruleByKey(pack, due.ruleKey, due.ruleVersion)
  if (rule.kind !== 'clock') {
    throw new AppError(
      ErrorIds.PACK_UNKNOWN_RULE,
      'A stored deadline names a rule that is not a clock',
      { ruleKey: due.ruleKey },
    )
  }
  if (rule.direction !== 'after') return null
  if ('unit' in rule.length && rule.length.unit === 'stated_date') return null
  const recomputed = computeSubjectDue(rule, due.startDate, {
    calendar,
    packVersion: due.packVersion,
  })
  return compareCivil(recomputed.due, due.due) > 0 ? recomputed : null
}

export function movedSubjectDue(due: SubjectDue, calendar: TownCalendar): SubjectDue | null {
  return movedWith(due, calendar, loadPack())
}

export async function moveOpenSubjectDues(
  tx: Tx,
  actor: AnyActor,
  calendar: TownCalendar,
  signal: AbortSignal,
  closedOn?: CivilDate,
): Promise<number> {
  signal.throwIfAborted()
  const pack = loadPack()
  let moved = 0

  async function record(
    entityType: string,
    entityId: string,
    before: SubjectDue,
    after: SubjectDue,
  ): Promise<void> {
    moved += 1
    await writeAudit(
      tx,
      {
        actor: toAuditActor(actor),
        action: 'subject_due.office_closure',
        entityType,
        entityId,
        before: { due: before.due },
        after: { ruleKey: after.ruleKey, due: after.due, closedOn: closedOn ?? null },
      },
      signal,
    )
  }

  const requests = await tx
    .select()
    .from(rtkRequests)
    .where(eq(rtkRequests.status, 'open'))
    .for('update')
  for (const row of requests) {
    const due = movedWith(row.responseDue, calendar, pack)
    if (due === null || row.openDueOn !== row.responseDue.due) continue
    await tx
      .update(rtkRequests)
      .set({ responseDue: due, openDueOn: due.due })
      .where(eq(rtkRequests.id, row.id))
    await record('rtk_requests', row.id, row.responseDue, due)
  }

  const unanswered = and(
    isNull(orderServiceRecipients.answeredOn),
    isNotNull(orderServiceRecipients.answerDue),
  )
  const liveOrders = await tx
    .select({ id: enforcementOrders.id })
    .from(enforcementOrders)
    .where(
      and(
        notInArray(enforcementOrders.status, [...NOT_LIVE_ORDER]),
        inArray(
          enforcementOrders.id,
          tx
            .select({ orderId: orderServiceRecipients.orderId })
            .from(orderServiceRecipients)
            .where(unanswered),
        ),
      ),
    )
    .orderBy(enforcementOrders.id)
    .for('update')
  const recipients =
    liveOrders.length === 0
      ? []
      : await tx
          .select()
          .from(orderServiceRecipients)
          .where(
            and(
              unanswered,
              inArray(
                orderServiceRecipients.orderId,
                liveOrders.map((order) => order.id),
              ),
            ),
          )
          .orderBy(orderServiceRecipients.id)
          .for('update')
  for (const row of recipients) {
    const stored = row.answerDue as SubjectDue
    const due = movedWith(stored, calendar, pack)
    if (due === null) continue
    await tx
      .update(orderServiceRecipients)
      .set({ answerDue: due })
      .where(eq(orderServiceRecipients.id, row.id))
    await record('order_service_recipients', row.id, stored, due)
  }

  const notices = await tx.select().from(cureNotices)
  for (const row of notices) {
    const due = movedWith(row.cureDue, calendar, pack)
    if (due === null) continue
    await tx.update(cureNotices).set({ cureDue: due }).where(eq(cureNotices.id, row.id))
    await record('cure_notices', row.id, row.cureDue, due)
  }

  const steps = await tx.select().from(orderCourtSteps).where(isNotNull(orderCourtSteps.appealDue))
  for (const row of steps) {
    const stored = row.appealDue as SubjectDue
    const due = movedWith(stored, calendar, pack)
    if (due === null) continue
    await tx.update(orderCourtSteps).set({ appealDue: due }).where(eq(orderCourtSteps.id, row.id))
    await record('order_court_steps', row.id, stored, due)
  }

  for (const row of await redateOpenCitationResponses(tx, calendar, signal)) {
    await record('citations', row.id, row.before, row.after)
  }

  return moved
}
