import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import { computeSubjectDue, type SubjectDue } from '@/features/clocks/subjectDue'
import { hasNoCountedLength } from '@/features/clocks/undatedClock'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { recordsLifecycleOf } from '@/features/rtk/recordsMove'
import { TIME_STATEMENT_EVENT } from '@/features/rtk/recordsMoveEffects'
import type { CivilDate } from '@/types/civilDate'

function intakeResponseRule(): ClockRule {
  const pack = loadPack()
  const lifecycle = recordsLifecycleOf(pack)
  const rule = (lifecycle.clockRules ?? [])
    .map((key) => ruleByKey(pack, key))
    .find(
      (r): r is ClockRule =>
        r.kind === 'clock' && r.startEvent !== TIME_STATEMENT_EVENT && !hasNoCountedLength(r),
    )
  if (rule === undefined) {
    throw new AppError(ErrorIds.RTK_INVARIANT, 'The records lifecycle binds no response clock')
  }
  return rule
}

export async function expectedIntakeDue(
  db: DbOrTx,
  receivedOn: CivilDate,
  signal: AbortSignal,
): Promise<SubjectDue> {
  const context = { calendar: await loadTownCalendar(db, signal), packVersion: loadPack().version }
  return computeSubjectDue(intakeResponseRule(), receivedOn, context)
}
