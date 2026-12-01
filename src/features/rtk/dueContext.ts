import type { SubjectDueContext } from '@/features/clocks/subjectDue'
import { packHolidayCalendar } from '@/features/packs/holidays'
import { loadPack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'

export function rtkDueContext(): SubjectDueContext {
  return {
    holidays: packHolidayCalendar(),
    packVersion: loadPack().version,
    policy: activePack().counting,
  }
}
