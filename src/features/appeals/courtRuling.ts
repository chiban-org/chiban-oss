import { and, eq, isNull } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { appealNodes, caseLinks, documents } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { lockApplication } from '@/features/applications/lockApplication'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { evidenceOf } from '@/features/documents/evidence'
import type { MoveError } from '@/features/lifecycle/runner/types'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { isAfterTownToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { recordRulingMove } from './courtRulingMove'

export const COURT_RULINGS = ['affirmed', 'reversed', 'remanded', 'dismissed'] as const
export type CourtRuling = (typeof COURT_RULINGS)[number]

export interface CourtRulingInput {
  petitionId: string
  ruledOn: CivilDate
  outcome: CourtRuling
  documentId?: string
}

export type CourtRulingError =
  | 'forbidden'
  | 'not_found'
  | 'future_date'
  | 'before_petition'
  | 'already_ruled'
  | 'document_not_found'
  | MoveError

const PENDING_STATUSES: readonly string[] = ['open', 'stayed']

async function documentOnApplication(
  tx: Tx,
  documentId: string | undefined,
  applicationId: string,
): Promise<boolean> {
  if (documentId === undefined) return true
  const [doc] = await tx
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.id, documentId), evidenceOf(applicationId)))
  return doc !== undefined
}

async function lockedPetition(tx: Tx, petitionId: string, signal: AbortSignal) {
  await lockClosuresShared(tx)
  const [listed] = await tx.select().from(appealNodes).where(eq(appealNodes.id, petitionId))
  if (listed?.kind !== 'court_petition' || listed.applicationId === null) return null
  if (listed.appealId !== null) await lockCaseRow(tx, { kind: 'appeal', id: listed.appealId })
  await lockApplication(tx, listed.applicationId)
  const app = await loadApplicationContext(tx, listed.applicationId, signal)
  const [petition] = await tx
    .select()
    .from(appealNodes)
    .where(eq(appealNodes.id, petitionId))
    .for('update')
  return petition === undefined || app === null ? null : { petition, app }
}

export async function recordCourtRuling(
  db: Db,
  actor: Actor,
  input: CourtRulingInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, CourtRulingError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.ruledOn, now, signal)) return err('future_date')
  return await transactionResult<void, CourtRulingError>(db, async (tx) => {
    const locked = await lockedPetition(tx, input.petitionId, signal)
    if (locked === null) return err('not_found')
    const { petition, app } = locked
    if (!PENDING_STATUSES.includes(petition.status)) return err('already_ruled')
    if (input.ruledOn < petition.occurredOn) return err('before_petition')
    if (!(await documentOnApplication(tx, input.documentId, app.id))) {
      return err('document_not_found')
    }
    if (petition.appealId !== null) {
      const moved = await recordRulingMove(
        tx,
        actor,
        { appealId: petition.appealId, ruledOn: input.ruledOn, outcome: input.outcome },
        { signal, now },
      )
      if (!moved.ok) return moved
    }
    await tx
      .update(appealNodes)
      .set({
        status: 'resolved',
        outcome: input.outcome,
        ruledOn: input.ruledOn,
        rulingDocumentId: input.documentId ?? null,
      })
      .where(eq(appealNodes.id, petition.id))
    await tx
      .update(caseLinks)
      .set({ endedOn: input.ruledOn })
      .where(
        and(
          eq(caseLinks.fromKind, 'appeal'),
          eq(caseLinks.fromId, petition.appealId ?? petition.id),
          isNull(caseLinks.endedOn),
        ),
      )
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'appeal.court_ruling',
        entityType: 'application',
        entityId: app.id,
        after: { petitionId: petition.id, ruledOn: input.ruledOn, outcome: input.outcome },
      },
      signal,
    )
    return ok(undefined)
  })
}
