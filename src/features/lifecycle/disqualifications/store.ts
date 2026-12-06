import { and, eq, gt, isNull, lte, or } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { caseDisqualifications, type DisqualificationKind } from '@/db/schema'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface DisqualificationInput {
  case: CaseRef
  userId: string
  ground: string
  kind: DisqualificationKind
  recordedOn: CivilDate
}

export async function recordDisqualification(
  tx: Tx,
  actor: Actor,
  input: DisqualificationInput,
  signal: AbortSignal,
): Promise<Result<{ id: string }, 'forbidden' | 'already_disqualified'>> {
  if (!(await hasCapability(tx, actor.userId, 'application.manage', signal)))
    return err('forbidden')
  await lockClosuresShared(tx)
  await lockCaseRow(tx, input.case)
  const [open] = await tx
    .select({ id: caseDisqualifications.id })
    .from(caseDisqualifications)
    .where(
      and(
        eq(caseDisqualifications.caseKind, input.case.kind),
        eq(caseDisqualifications.caseId, input.case.id),
        eq(caseDisqualifications.userId, input.userId),
        or(
          isNull(caseDisqualifications.withdrawnOn),
          gt(caseDisqualifications.withdrawnOn, input.recordedOn),
        ),
      ),
    )
  if (open !== undefined) return err('already_disqualified')
  const [row] = await tx
    .insert(caseDisqualifications)
    .values({
      caseKind: input.case.kind,
      caseId: input.case.id,
      userId: input.userId,
      ground: input.ground,
      kind: input.kind,
      recordedBy: actor.userId,
      recordedOn: input.recordedOn,
    })
    .returning({ id: caseDisqualifications.id })
  const id = row?.id
  if (id === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'disqualification not inserted')
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'case.disqualification.record',
      entityType: 'case_disqualification',
      entityId: id,
      after: { userId: input.userId, kind: input.kind, ground: input.ground },
    },
    signal,
  )
  return ok({ id })
}

export async function withdrawDisqualification(
  tx: Tx,
  actor: Actor,
  id: string,
  withdrawnOn: CivilDate,
  signal: AbortSignal,
): Promise<Result<void, 'forbidden' | 'not_found'>> {
  if (!(await hasCapability(tx, actor.userId, 'application.manage', signal)))
    return err('forbidden')
  await lockClosuresShared(tx)
  const [found] = await tx
    .select({ caseKind: caseDisqualifications.caseKind, caseId: caseDisqualifications.caseId })
    .from(caseDisqualifications)
    .where(eq(caseDisqualifications.id, id))
  if (found === undefined) return err('not_found')
  await lockCaseRow(tx, { kind: found.caseKind, id: found.caseId })
  await tx
    .update(caseDisqualifications)
    .set({ withdrawnOn })
    .where(and(eq(caseDisqualifications.id, id), isNull(caseDisqualifications.withdrawnOn)))
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'case.disqualification.withdraw',
      entityType: 'case_disqualification',
      entityId: id,
      after: { withdrawnOn },
    },
    signal,
  )
  return ok(undefined)
}

export async function disqualifiedOn(
  db: DbOrTx,
  ref: CaseRef,
  on: CivilDate,
): Promise<{ userId: string; ground: string }[]> {
  return await db
    .select({ userId: caseDisqualifications.userId, ground: caseDisqualifications.ground })
    .from(caseDisqualifications)
    .where(
      and(
        eq(caseDisqualifications.caseKind, ref.kind),
        eq(caseDisqualifications.caseId, ref.id),
        lte(caseDisqualifications.recordedOn, on),
        or(isNull(caseDisqualifications.withdrawnOn), gt(caseDisqualifications.withdrawnOn, on)),
      ),
    )
    .orderBy(caseDisqualifications.createdAt)
}
