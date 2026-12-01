import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { cureNotices, orderCourtSteps, orderServiceRecipients, rtkRequests } from '@/db/schema'
import { computeSubjectDue, type SubjectDue } from '@/features/clocks/subjectDue'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { compareCivil } from '@/types/civilDate'

export function movedSubjectDue(due: SubjectDue, calendar: TownCalendar): SubjectDue | null {
  const rule = ruleByKey(loadPack(), due.ruleKey, due.ruleVersion)
  if (rule.kind !== 'clock') {
    throw new AppError(
      ErrorIds.PACK_UNKNOWN_RULE,
      'A stored deadline names a rule that is not a clock',
      {
        ruleKey: due.ruleKey,
      },
    )
  }
  if ('unit' in rule.length && rule.length.unit === 'stated_date') return null
  const recomputed = computeSubjectDue(rule, due.startDate, {
    calendar,
    packVersion: due.packVersion,
  })
  return compareCivil(recomputed.due, due.due) > 0 ? recomputed : null
}

export async function moveOpenSubjectDues(
  tx: Tx,
  calendar: TownCalendar,
  signal: AbortSignal,
): Promise<number> {
  signal.throwIfAborted()
  let moved = 0

  const requests = await tx.select().from(rtkRequests).where(eq(rtkRequests.status, 'open'))
  for (const row of requests) {
    const due = movedSubjectDue(row.responseDue, calendar)
    if (due === null || row.openDueOn !== row.responseDue.due) continue
    await tx
      .update(rtkRequests)
      .set({ responseDue: due, openDueOn: due.due })
      .where(eq(rtkRequests.id, row.id))
    moved += 1
  }

  const recipients = await tx
    .select()
    .from(orderServiceRecipients)
    .where(
      and(isNull(orderServiceRecipients.answeredOn), isNotNull(orderServiceRecipients.answerDue)),
    )
  for (const row of recipients) {
    const due = movedSubjectDue(row.answerDue as SubjectDue, calendar)
    if (due === null) continue
    await tx
      .update(orderServiceRecipients)
      .set({ answerDue: due })
      .where(eq(orderServiceRecipients.id, row.id))
    moved += 1
  }

  const notices = await tx.select().from(cureNotices)
  for (const row of notices) {
    const due = movedSubjectDue(row.cureDue, calendar)
    if (due === null) continue
    await tx.update(cureNotices).set({ cureDue: due }).where(eq(cureNotices.id, row.id))
    moved += 1
  }

  const steps = await tx.select().from(orderCourtSteps).where(isNotNull(orderCourtSteps.appealDue))
  for (const row of steps) {
    const due = movedSubjectDue(row.appealDue as SubjectDue, calendar)
    if (due === null) continue
    await tx.update(orderCourtSteps).set({ appealDue: due }).where(eq(orderCourtSteps.id, row.id))
    moved += 1
  }

  return moved
}
