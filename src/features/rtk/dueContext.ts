import type { DbOrTx } from '@/db/client'
import type { SubjectDueContext } from '@/features/clocks/subjectDue'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack } from '@/features/packs/loadPack'

export async function rtkDueContext(db: DbOrTx, signal: AbortSignal): Promise<SubjectDueContext> {
  return { calendar: await loadTownCalendar(db, signal), packVersion: loadPack().version }
}
