import { eq, sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { noticeItems, noticeProofSupersessions, noticeProofs, noticeSets } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type SignContinuityError =
  | 'forbidden'
  | 'not_found'
  | 'not_a_sign_proof'
  | 'before_hearing'
  | 'future_date'
  | 'superseded'
  | 'already_attested'

export interface SignContinuityInput {
  proofId: string
  attestedOn: CivilDate
}

export async function attestSignContinuity(
  db: Db,
  actor: Actor,
  input: SignContinuityInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, SignContinuityError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  return await transactionResult<void, SignContinuityError>(db, async (tx) => {
    const [row] = await tx
      .select({
        channel: noticeItems.channel,
        anchorDate: noticeSets.anchorDate,
        attestedOn: noticeProofs.continuityAttestedOn,
        superseded: sql<boolean>`${noticeProofs.id} in (select ${noticeProofSupersessions.proofId} from ${noticeProofSupersessions})`,
      })
      .from(noticeProofs)
      .innerJoin(noticeItems, eq(noticeItems.id, noticeProofs.itemId))
      .innerJoin(noticeSets, eq(noticeSets.id, noticeItems.setId))
      .where(eq(noticeProofs.id, input.proofId))
      .for('update', { of: noticeProofs })
    if (row === undefined) return err('not_found')
    if (row.channel !== 'on_property_sign') return err('not_a_sign_proof')
    if (row.superseded) return err('superseded')
    if (row.attestedOn !== null) return err('already_attested')
    if (compareCivil(input.attestedOn, row.anchorDate as CivilDate) < 0)
      return err('before_hearing')
    if (compareCivil(input.attestedOn, await townToday(tx, now, signal)) > 0) {
      return err('future_date')
    }
    await tx
      .update(noticeProofs)
      .set({ continuityAttestedOn: input.attestedOn, continuityAttestedBy: actor.userId })
      .where(eq(noticeProofs.id, input.proofId))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'notice.sign_continuity',
        entityType: 'notice_proof',
        entityId: input.proofId,
        after: { attestedOn: input.attestedOn },
      },
      signal,
    )
    return ok(undefined)
  })
}
