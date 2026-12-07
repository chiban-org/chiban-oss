import { and, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { applications, decisionNotices, documents } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import {
  mayBeDecisionNotice,
  notDecisionDocumentIds,
} from '@/features/applications/decisionNoticeDocuments'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { mayActOnApplication } from '@/features/authz/classificationScope'
import { emitCaseEvent } from '@/features/lifecycle/events/caseEvents'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { isAfterTownToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const UNDECIDED: readonly StateCategory[] = ['intake', 'open']

export type DecisionNoticeError =
  | 'forbidden'
  | 'not_found'
  | 'already_recorded'
  | 'future_date'
  | 'document_not_found'
  | 'not_a_decision_document'
  | 'no_decision'

export async function recordDecisionNotice(
  db: Db,
  actor: Actor,
  input: { applicationId: string; documentId: string; mailedOn: CivilDate },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, DecisionNoticeError>> {
  signal.throwIfAborted()
  if (!(await mayActOnApplication(db, actor, 'permit.issue', input.applicationId, signal))) {
    return err('forbidden')
  }
  if (await isAfterTownToday(db, input.mailedOn, now, signal)) return err('future_date')
  return await transactionResult<void, DecisionNoticeError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const [app] = await tx
      .select({
        id: applications.id,
        stateCategory: applications.stateCategory,
        lifecycleKey: applications.lifecycleKey,
      })
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .for('update')
    if (app === undefined) return err('not_found')
    if (UNDECIDED.includes(app.stateCategory)) return err('no_decision')
    const [doc] = await tx
      .select({ id: documents.id, docKind: documents.docKind })
      .from(documents)
      .where(
        and(
          eq(documents.id, input.documentId),
          eq(documents.recordKind, 'application'),
          eq(documents.recordId, app.id),
        ),
      )
    if (doc === undefined) return err('document_not_found')
    const excluded = await notDecisionDocumentIds(tx, app.id)
    if (!mayBeDecisionNotice({ documentId: doc.id, docKind: doc.docKind }, excluded)) {
      return err('not_a_decision_document')
    }
    const [existing] = await tx
      .select({ id: decisionNotices.applicationId })
      .from(decisionNotices)
      .where(eq(decisionNotices.applicationId, app.id))
    if (existing !== undefined) return err('already_recorded')
    await tx.insert(decisionNotices).values({
      applicationId: app.id,
      documentId: doc.id,
      mailedOn: input.mailedOn,
      recordedBy: actor.userId,
    })
    if (app.lifecycleKey !== null) {
      await emitCaseEvent(
        tx,
        { kind: 'application', id: app.id },
        'decision_notice_sent',
        input.mailedOn,
        signal,
        { now },
      )
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'application.decision_notice',
        entityType: 'application',
        entityId: app.id,
        after: { documentId: doc.id, mailedOn: input.mailedOn },
      },
      signal,
    )
    return ok(undefined)
  })
}
