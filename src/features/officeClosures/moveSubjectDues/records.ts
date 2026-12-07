import { eq } from 'drizzle-orm'
import { rtkRequests } from '@/db/schema'
import { type DueMove, movedWith } from './movedWith'

export async function moveRecordsRequestDues({ tx, calendar, pack, record }: DueMove) {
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
}
