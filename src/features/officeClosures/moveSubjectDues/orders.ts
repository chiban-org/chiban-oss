import { and, eq, inArray, isNotNull, isNull, notInArray } from 'drizzle-orm'
import { enforcementOrders, orderCourtSteps, orderServiceRecipients } from '@/db/schema'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import { type DueMove, movedWith } from './movedWith'

export async function moveOrderAnswerDues({ tx, calendar, pack, record }: DueMove) {
  const unanswered = and(
    isNull(orderServiceRecipients.answeredOn),
    isNotNull(orderServiceRecipients.answerDue),
  )
  const liveOrders = await tx
    .select({ id: enforcementOrders.id })
    .from(enforcementOrders)
    .where(
      and(
        notInArray(enforcementOrders.stateCategory, ['intake', ...TERMINAL_CATEGORIES]),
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
}

export async function moveCourtStepAppealDues({ tx, calendar, pack, record }: DueMove) {
  const steps = await tx.select().from(orderCourtSteps).where(isNotNull(orderCourtSteps.appealDue))
  for (const row of steps) {
    const stored = row.appealDue as SubjectDue
    const due = movedWith(stored, calendar, pack)
    if (due === null) continue
    await tx.update(orderCourtSteps).set({ appealDue: due }).where(eq(orderCourtSteps.id, row.id))
    await record('order_court_steps', row.id, stored, due)
  }
}
