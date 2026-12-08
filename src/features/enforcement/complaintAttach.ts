import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import { complaints, documents, type EnforcementStatus, enforcementCases } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { disclosureOf } from '@/features/disclosure/disclosureOf'
import { nowAfterLastMove } from '@/features/enforcement/caseLifecycle'
import { untouchedShells } from '@/features/enforcement/complaintShells'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { err, ok, type Result } from '@/types/result'

export type AttachComplaintError =
  | 'forbidden'
  | 'not_found'
  | 'complaint_not_found'
  | 'case_not_open'
  | 'already_on_case'
  | 'complaint_case_in_progress'
  | 'public_text_required'

export const ENDED_CASE_STATUSES: readonly EnforcementStatus[] = [
  'no_violation',
  'resolved',
  'closed',
]

interface Moved {
  complaintNumber: string
  closedCaseNumber: string | null
}

async function lockedCase(tx: Tx, caseId: string) {
  const [row] = await tx
    .select()
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseId))
    .for('update')
  return row
}

async function closeShell(
  tx: Tx,
  actor: Actor,
  shell: typeof enforcementCases.$inferSelect,
  context: { reason: string; signal: AbortSignal; now: Date; targetCaseId: string },
): Promise<void> {
  await tx
    .update(documents)
    .set({ recordId: context.targetCaseId })
    .where(
      and(
        eq(documents.recordKind, 'enforcement_case'),
        eq(documents.recordId, shell.id),
        eq(documents.docKind, 'enforcement_photo'),
      ),
    )
  const moved = await moveCase(
    tx,
    actor,
    {
      case: { kind: 'enforcement_case', id: shell.id },
      purpose: 'close_shell',
      expectedRowVersion: shell.rowVersion,
      kindInput: { closureReason: context.reason },
    },
    context.signal,
    await nowAfterLastMove(tx, shell.id, context.now, context.signal),
  )
  if (!moved.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The complaint shell could not be closed', {
      error: moved.error,
    })
  }
}

export async function attachComplaint(
  db: Db,
  actor: Actor,
  input: { caseId: string; complaintId: string },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<Moved, AttachComplaintError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  return await transactionResult<Moved, AttachComplaintError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const target = await lockedCase(tx, input.caseId)
    if (target === undefined) return err('not_found')
    if (ENDED_CASE_STATUSES.includes(target.status)) return err('case_not_open')
    const [complaint] = await tx
      .select()
      .from(complaints)
      .where(eq(complaints.id, input.complaintId))
      .for('update')
    if (complaint === undefined || complaint.isProbe) return err('complaint_not_found')
    if (complaint.caseId === target.id) return err('already_on_case')
    if (
      complaint.descriptionPublic === null &&
      (await disclosureOf(tx, { kind: 'enforcement_case', id: target.id }, signal)).disclosable
    ) {
      return err('public_text_required')
    }
    const shell = complaint.caseId === null ? undefined : await lockedCase(tx, complaint.caseId)
    if (shell !== undefined && !(await untouchedShells(tx, [shell.id])).has(shell.id)) {
      return err('complaint_case_in_progress')
    }
    await tx.update(complaints).set({ caseId: target.id }).where(eq(complaints.id, complaint.id))
    if (shell !== undefined) {
      const reason = `Complaint ${complaint.number} was moved to case ${target.number}.`
      await closeShell(tx, actor, shell, { reason, signal, now, targetCaseId: target.id })
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.complaint_attached',
        entityType: 'enforcement_case',
        entityId: target.id,
        before: { complaintCaseId: complaint.caseId },
        after: {
          complaintId: complaint.id,
          complaintNumber: complaint.number,
          fromCaseNumber: shell?.number ?? null,
        },
      },
      signal,
    )
    return ok({ complaintNumber: complaint.number, closedCaseNumber: shell?.number ?? null })
  })
}
