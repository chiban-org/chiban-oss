import type { Db, Tx } from '@/db/client'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { lockApplication } from '@/features/applications/lockApplication'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { createClock } from '@/features/clocks/createClock'
import { certificateRuleKey } from '@/features/clocks/followUpKeys'
import { openFollowUpClock, unreleasedCertificateId } from '@/features/followUps/followUpRows'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface AmendmentInput {
  applicationId: string
  amendedOn: CivilDate
  description: string
}

export type AmendmentError =
  | 'forbidden'
  | 'not_found'
  | 'no_certificate_filed'
  | 'certificate_open'
  | 'future_date'
  | 'description_required'

interface Amending {
  actor: Actor
  input: AmendmentInput
  now: Date
}

async function amendInTransaction(
  tx: Tx,
  { actor, input, now }: Amending,
  signal: AbortSignal,
): Promise<Result<{ clockId: string }, AmendmentError>> {
  await lockClosuresShared(tx)
  if ((await lockApplication(tx, input.applicationId)) === null) return err('not_found')
  const ruleKey = certificateRuleKey()
  if (ruleKey === null || (await unreleasedCertificateId(tx, input.applicationId)) === null) {
    return err('no_certificate_filed')
  }
  if ((await openFollowUpClock(tx, input.applicationId, ruleKey)) !== null) {
    return err('certificate_open')
  }
  if (compareCivil(input.amendedOn, await townToday(tx, now, signal)) > 0) {
    return err('future_date')
  }
  const app = await loadApplicationContext(tx, input.applicationId, signal)
  if (app === null) return err('not_found')
  const pack = loadPack()
  const rule = ruleByKey(pack, ruleKey)
  if (rule.kind !== 'clock') return err('no_certificate_filed')
  const clockId = await createClock(
    tx,
    {
      owner: { kind: 'application', id: input.applicationId },
      rule,
      facts: app.facts,
      event: 'final_action_taken',
      recordedEvent: 'restriction_amended',
      onDate: input.amendedOn,
      pack,
    },
    signal,
  )
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'follow_up.restriction.amend',
      entityType: 'application',
      entityId: input.applicationId,
      after: { amendedOn: input.amendedOn, description: input.description.trim(), clockId },
    },
    signal,
  )
  return ok({ clockId })
}

export async function recordRestrictionAmendment(
  db: Db,
  actor: Actor,
  input: AmendmentInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ clockId: string }, AmendmentError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'application.manage', signal))) {
    return err('forbidden')
  }
  if (input.description.trim() === '') return err('description_required')
  return await transactionResult(db, (tx) => amendInTransaction(tx, { actor, input, now }, signal))
}
