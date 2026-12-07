import type { Tx } from '@/db/client'
import { type AnyActor, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import { moveCitationResponseDues } from './moveSubjectDues/citations'
import { moveCureDues } from './moveSubjectDues/cure'
import type { DueMove } from './moveSubjectDues/movedWith'
import { moveCourtStepAppealDues, moveOrderAnswerDues } from './moveSubjectDues/orders'
import { moveRecordsRequestDues } from './moveSubjectDues/records'

export async function moveOpenSubjectDues(
  tx: Tx,
  actor: AnyActor,
  calendar: TownCalendar,
  signal: AbortSignal,
  closedOn?: CivilDate,
): Promise<number> {
  signal.throwIfAborted()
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

  const move: DueMove = { tx, calendar, pack: loadPack(), signal, record }
  await moveRecordsRequestDues(move)
  await moveOrderAnswerDues(move)
  await moveCureDues(move)
  await moveCourtStepAppealDues(move)
  await moveCitationResponseDues(move)
  return moved
}
