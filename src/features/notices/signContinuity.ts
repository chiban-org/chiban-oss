import { eq, sql } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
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
  | 'hearing_not_held'

export interface SignContinuityInput {
  proofId: string
  attestedOn: CivilDate
}

async function earliestAttestation(
  tx: Tx,
  setId: string,
  anchorDate: CivilDate,
): Promise<CivilDate | 'hearing_not_held'> {
  const found = await tx.execute<{ status: string; held_on: string | null }>(sql`
    with recursive chain(id) as (
      select ${setId}::uuid
      union
      select s.id from notice_sets s join chain c on s.inherited_from = c.id
    )
    select h.status, h.held_on::text as held_on
    from hearings h join chain on h.notice_set_id = chain.id
    union all
    select l.status, l.held_on::text as held_on
    from legislative_hearings l join chain on l.notice_set_id = chain.id`)
  if (found.rows.length === 0) return anchorDate
  const held = found.rows.find((h) => h.status === 'held' && h.held_on !== null)
  return held?.held_on == null ? 'hearing_not_held' : (held.held_on as CivilDate)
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
        setId: noticeItems.setId,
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
    const earliest = await earliestAttestation(tx, row.setId, row.anchorDate as CivilDate)
    if (earliest === 'hearing_not_held') return err('hearing_not_held')
    if (compareCivil(input.attestedOn, earliest) < 0) return err('before_hearing')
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
