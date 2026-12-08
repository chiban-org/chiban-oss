import { eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { clocks, type FollowUpKind, followUpFilings } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { lockApplication } from '@/features/applications/lockApplication'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { requireDue } from '@/features/clocks/clockDue'
import { followUpEvidenceRefusal } from '@/features/followUps/evidence'
import {
  openFollowUpClock,
  ruleKeyOfKind,
  unreleasedCertificateId,
} from '@/features/followUps/followUpRows'
import { type ReleaseDateRefusal, releaseDateRefusal } from '@/features/followUps/releaseDate'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface FilingInput {
  applicationId: string
  kind: FollowUpKind
  filedOn: CivilDate
  reference: string
  documentId: string
  release?: { filedOn: CivilDate; reference: string }
}

export type FilingError =
  | 'forbidden'
  | 'not_found'
  | 'no_open_follow_up'
  | 'future_date'
  | 'before_final_action'
  | 'reference_required'
  | 'document_not_found'
  | 'wrong_document'
  | 'release_required'
  | 'release_not_expected'
  | ReleaseDateRefusal

type Release = { releasesFilingId: string; filedOn: CivilDate; reference: string } | null

async function releaseOf(
  tx: Tx,
  input: FilingInput,
  today: CivilDate,
): Promise<Result<Release, FilingError>> {
  const earlier =
    input.kind === 'restriction_certificate'
      ? await unreleasedCertificateId(tx, input.applicationId)
      : null
  if (earlier === null) return input.release === undefined ? ok(null) : err('release_not_expected')
  if (input.release === undefined) return err('release_required')
  const reference = input.release.reference.trim()
  if (reference === '') return err('release_required')
  const refused = await releaseDateRefusal(
    tx,
    {
      applicationId: input.applicationId,
      releasesFilingId: earlier,
      releasedOn: input.release.filedOn,
    },
    today,
  )
  if (refused !== null) return err(refused)
  return ok({ releasesFilingId: earlier, filedOn: input.release.filedOn, reference })
}

interface Recording {
  actor: Actor
  input: FilingInput
  now: Date
}

type OpenClock = NonNullable<Awaited<ReturnType<typeof openFollowUpClock>>>

async function filingRefusal(
  tx: Tx,
  input: FilingInput,
  clock: OpenClock,
  today: CivilDate,
): Promise<FilingError | null> {
  if (compareCivil(input.filedOn, today) > 0) return 'future_date'
  if (compareCivil(input.filedOn, clock.startDate as CivilDate) < 0) return 'before_final_action'
  if (input.reference.trim() === '') return 'reference_required'
  return await followUpEvidenceRefusal(tx, input.applicationId, input.documentId)
}

async function insertFiling(
  tx: Tx,
  { actor, input }: Recording,
  clock: OpenClock,
  release: Release,
): Promise<string> {
  const [row] = await tx
    .insert(followUpFilings)
    .values({
      applicationId: input.applicationId,
      clockId: clock.id,
      kind: input.kind,
      filedOn: input.filedOn,
      reference: input.reference.trim(),
      documentId: input.documentId,
      releasesFilingId: release?.releasesFilingId ?? null,
      releaseFiledOn: release?.filedOn ?? null,
      releaseReference: release?.reference ?? null,
      recordedBy: actor.userId,
    })
    .returning({ id: followUpFilings.id })
  await tx
    .update(clocks)
    .set({ status: 'met', metOn: input.filedOn })
    .where(eq(clocks.id, clock.id))
  return row?.id ?? ''
}

async function recordInTransaction(
  tx: Tx,
  recording: Recording,
  signal: AbortSignal,
): Promise<Result<{ filingId: string; late: boolean }, FilingError>> {
  const { actor, input } = recording
  await lockClosuresShared(tx)
  if ((await lockApplication(tx, input.applicationId)) === null) return err('not_found')
  const ruleKey = ruleKeyOfKind(input.kind)
  const clock = ruleKey === null ? null : await openFollowUpClock(tx, input.applicationId, ruleKey)
  if (clock === null) return err('no_open_follow_up')
  const today = await townToday(tx, recording.now, signal)
  const refused = await filingRefusal(tx, input, clock, today)
  if (refused !== null) return err(refused)
  const release = await releaseOf(tx, input, today)
  if (!release.ok) return release
  const filingId = await insertFiling(tx, recording, clock, release.value)
  const late = compareCivil(input.filedOn, requireDue(clock)) > 0
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'follow_up.filing.record',
      entityType: 'application',
      entityId: input.applicationId,
      after: {
        kind: input.kind,
        filedOn: input.filedOn,
        reference: input.reference.trim(),
        late,
        releasesFilingId: release.value?.releasesFilingId ?? null,
      },
    },
    signal,
  )
  return ok({ filingId, late })
}

export async function recordFollowUpFiling(
  db: Db,
  actor: Actor,
  input: FilingInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ filingId: string; late: boolean }, FilingError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'application.manage', signal))) {
    return err('forbidden')
  }
  return await transactionResult(db, (tx) => recordInTransaction(tx, { actor, input, now }, signal))
}
