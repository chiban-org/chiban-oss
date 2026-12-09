import { asc, eq, inArray, isNull } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { complaints, files, heldComplaints } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { enforcementAreaOf } from '@/features/areas/enforcementArea'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { openCaseIn } from '@/features/enforcement/cases'
import {
  attachStoredComplaintPhotos,
  type CleanPhoto,
  type StoredPhoto,
  storeComplaintPhotos,
} from '@/features/enforcement/complaintPhotos'
import type { NewComplaint } from '@/features/enforcement/complaints'
import { nextEnforcementNumber } from '@/features/enforcement/numbering'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { ObjectStore } from '@/features/storage/objectStore'
import { townToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'

export type HeldComplaintRow = typeof heldComplaints.$inferSelect

export interface ComplaintAttachments {
  store: ObjectStore
  photos: CleanPhoto[]
}

export async function holdIfBarred(
  tx: Tx,
  complaint: NewComplaint,
  run: { now: Date; signal: AbortSignal; attachments?: ComplaintAttachments | undefined },
): Promise<{ heldComplaintId: string; number: string } | null> {
  const parcelId = complaint.parcelId ?? null
  if (parcelId === null) return null
  const { now, signal } = run
  const area = await enforcementAreaOf(tx, parcelId, await townToday(tx, now, signal))
  if (!area.barred || area.areaKey === null) return null
  const { number, today } = await nextEnforcementNumber(tx, 'CP', now, signal)
  const photos =
    run.attachments === undefined
      ? []
      : await storeComplaintPhotos(tx, run.attachments.store, run.attachments.photos, signal)
  const [row] = await tx
    .insert(heldComplaints)
    .values({
      number,
      channel: complaint.channel,
      receivedOn: today,
      locationText: complaint.locationText,
      parcelId,
      areaKey: area.areaKey,
      description: complaint.description,
      complainantName: complaint.name ?? null,
      complainantEmail: complaint.email ?? null,
      complainantPhone: complaint.phone ?? null,
      photoSha256s: photos.map((p) => p.sha256),
      createdBy: complaint.createdBy ?? null,
    })
    .returning({ id: heldComplaints.id })
  return { heldComplaintId: row?.id ?? '', number }
}

export async function listHeldComplaints(
  db: Db,
  actor: Actor,
  signal: AbortSignal,
): Promise<HeldComplaintRow[]> {
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return []
  return await db
    .select()
    .from(heldComplaints)
    .where(isNull(heldComplaints.caseId))
    .orderBy(asc(heldComplaints.receivedOn), asc(heldComplaints.number))
}

async function storedPhotosOf(tx: Tx, hashes: readonly string[]): Promise<StoredPhoto[]> {
  if (hashes.length === 0) return []
  const rows = await tx
    .select({ sha256: files.sha256, contentType: files.contentType })
    .from(files)
    .where(inArray(files.sha256, [...hashes]))
  const types = new Map(rows.map((r) => [r.sha256, r.contentType]))
  return hashes.map((sha256) => ({ sha256, contentType: types.get(sha256) ?? 'image/jpeg' }))
}

async function complaintFrom(tx: Tx, held: HeldComplaintRow, caseId: string): Promise<string> {
  const [row] = await tx
    .insert(complaints)
    .values({
      number: held.number,
      caseId,
      channel: held.channel,
      receivedOn: held.receivedOn,
      locationText: held.locationText,
      parcelId: held.parcelId,
      descriptionOriginal: held.description,
      complainantName: held.complainantName,
      complainantEmail: held.complainantEmail,
      complainantPhone: held.complainantPhone,
      createdBy: held.createdBy,
    })
    .returning({ id: complaints.id })
  return row?.id ?? ''
}

export type OpenHeldError = 'forbidden' | 'not_found' | 'already_opened' | 'not_allowed_in_area'

export async function openCaseFromHeldComplaint(
  db: Db,
  actor: Actor,
  input: { heldComplaintId: string; now?: Date },
  signal: AbortSignal,
): Promise<Result<{ caseId: string; number: string }, OpenHeldError>> {
  signal.throwIfAborted()
  const now = input.now ?? new Date()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  return await transactionResult<{ caseId: string; number: string }, OpenHeldError>(
    db,
    async (tx) => {
      await lockClosuresShared(tx)
      const [held] = await tx
        .select()
        .from(heldComplaints)
        .where(eq(heldComplaints.id, input.heldComplaintId))
        .for('update')
      if (held === undefined) return err('not_found')
      if (held.caseId !== null) return err('already_opened')
      const opened = await openCaseIn(
        tx,
        actor,
        { parcelId: held.parcelId, locationText: held.locationText },
        { now, signal },
      )
      if (!opened.ok) return opened
      const { caseId } = opened.value
      const complaintId = await complaintFrom(tx, held, caseId)
      await attachStoredComplaintPhotos(
        tx,
        {
          caseId,
          photos: await storedPhotosOf(tx, held.photoSha256s),
          actor,
        },
        signal,
      )
      const openedOn = await townToday(tx, now, signal)
      await tx
        .update(heldComplaints)
        .set({ caseId, complaintId, openedOn })
        .where(eq(heldComplaints.id, held.id))
      await writeAudit(
        tx,
        {
          actor: { kind: 'user', userId: actor.userId },
          action: 'enforcement.held_complaint_opened',
          entityType: 'held_complaint',
          entityId: held.id,
          after: { number: held.number, caseId },
        },
        signal,
      )
      return ok(opened.value)
    },
  )
}
