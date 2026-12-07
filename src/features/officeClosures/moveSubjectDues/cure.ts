import { eq } from 'drizzle-orm'
import { cureNotices } from '@/db/schema'
import { type DueMove, movedWith } from './movedWith'

export async function moveCureDues({ tx, calendar, pack, record }: DueMove) {
  const notices = await tx.select().from(cureNotices)
  for (const row of notices) {
    const due = movedWith(row.cureDue, calendar, pack)
    if (due === null) continue
    await tx.update(cureNotices).set({ cureDue: due }).where(eq(cureNotices.id, row.id))
    await record('cure_notices', row.id, row.cureDue, due)
  }
}
