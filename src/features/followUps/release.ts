import type { Db, Tx } from '@/db/client'
import { followUpReleases } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { lockApplication } from '@/features/applications/lockApplication'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { certificateRuleKey } from '@/features/clocks/followUpKeys'
import {
  type FollowUpEvidenceRefusal,
  followUpEvidenceRefusal,
} from '@/features/followUps/evidence'
import { openFollowUpClock, unreleasedCertificateId } from '@/features/followUps/followUpRows'
import { type ReleaseDateRefusal, releaseDateRefusal } from '@/features/followUps/releaseDate'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface ReleaseInput {
  applicationId: string
  releasedOn: CivilDate
  reference: string
  documentId: string
}

export type ReleaseError =
  | 'forbidden'
  | 'not_found'
  | 'reference_required'
  | 'nothing_to_release'
  | 'certificate_open'
  | ReleaseDateRefusal
  | FollowUpEvidenceRefusal

interface Releasing {
  actor: Actor
  input: ReleaseInput
  now: Date
}

async function releaseRefusal(
  tx: Tx,
  { input, now }: Releasing,
  releasesFilingId: string,
  signal: AbortSignal,
): Promise<ReleaseError | null> {
  const key = certificateRuleKey()
  if (key !== null && (await openFollowUpClock(tx, input.applicationId, key)) !== null) {
    return 'certificate_open'
  }
  const today = await townToday(tx, now, signal)
  const dated = await releaseDateRefusal(
    tx,
    { applicationId: input.applicationId, releasesFilingId, releasedOn: input.releasedOn },
    today,
  )
  if (dated !== null) return dated
  return await followUpEvidenceRefusal(tx, input.applicationId, input.documentId)
}

async function releaseInTransaction(
  tx: Tx,
  releasing: Releasing,
  signal: AbortSignal,
): Promise<Result<{ releaseId: string }, ReleaseError>> {
  const { actor, input } = releasing
  await lockClosuresShared(tx)
  if ((await lockApplication(tx, input.applicationId)) === null) return err('not_found')
  const releasesFilingId = await unreleasedCertificateId(tx, input.applicationId)
  if (releasesFilingId === null) return err('nothing_to_release')
  const refused = await releaseRefusal(tx, releasing, releasesFilingId, signal)
  if (refused !== null) return err(refused)
  const reference = input.reference.trim()
  const [row] = await tx
    .insert(followUpReleases)
    .values({
      applicationId: input.applicationId,
      releasesFilingId,
      releasedOn: input.releasedOn,
      reference,
      documentId: input.documentId,
      recordedBy: actor.userId,
    })
    .returning({ id: followUpReleases.id })
  const releaseId = row?.id ?? ''
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'follow_up.release.record',
      entityType: 'application',
      entityId: input.applicationId,
      after: { releaseId, releasesFilingId, releasedOn: input.releasedOn, reference },
    },
    signal,
  )
  return ok({ releaseId })
}

export async function recordCertificateRelease(
  db: Db,
  actor: Actor,
  input: ReleaseInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ releaseId: string }, ReleaseError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'application.manage', signal))) {
    return err('forbidden')
  }
  if (input.reference.trim() === '') return err('reference_required')
  return await transactionResult(db, (tx) =>
    releaseInTransaction(tx, { actor, input, now }, signal),
  )
}
