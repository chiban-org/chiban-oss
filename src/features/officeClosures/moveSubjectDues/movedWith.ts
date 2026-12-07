import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { computeSubjectDue, type SubjectDue } from '@/features/clocks/subjectDue'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { type Pack, ruleByKey } from '@/features/packs/loadPack'
import { compareCivil } from '@/types/civilDate'

export type RecordMovedDue = (
  entityType: string,
  entityId: string,
  before: SubjectDue,
  after: SubjectDue,
) => Promise<void>

export interface DueMove {
  tx: Tx
  calendar: TownCalendar
  pack: Pack
  signal: AbortSignal
  record: RecordMovedDue
}

export function movedWith(due: SubjectDue, calendar: TownCalendar, pack: Pack): SubjectDue | null {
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
