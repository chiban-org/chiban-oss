import { z } from 'zod'
import type { Db, Tx } from '@/db/client'
import { complaints } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { enforcementAreaOf } from '@/features/areas/enforcementArea'
import type { SystemActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { openPinnedCase } from '@/features/enforcement/caseLifecycle'
import { attachComplaintPhotos } from '@/features/enforcement/complaintPhotos'
import { type ComplaintAttachments, holdIfBarred } from '@/features/enforcement/heldComplaints'
import { nextEnforcementNumber } from '@/features/enforcement/numbering'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { linkRecordToParcel } from '@/features/parcels/recordLinks'
import { townToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'

export const MAX_COMPLAINT_CHARS = 5000

const COMPLAINT_OPENER: SystemActor = { kind: 'system', job: 'enforcement.complaint_intake' }

const ComplaintSchema = z.object({
  channel: z.enum(['public_named', 'staff_entry']),
  locationText: z.string().trim().min(1).max(300),
  description: z.string().trim().min(1).max(MAX_COMPLAINT_CHARS),
  parcelId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().email().max(320).optional(),
  phone: z.string().trim().min(1).max(40).optional(),
})

export type ComplaintInput = z.input<typeof ComplaintSchema>

export interface NewComplaint {
  channel: 'anonymous_web' | 'public_named' | 'staff_entry'
  locationText: string
  description: string
  parcelId?: string | null
  name?: string | null
  email?: string | null
  phone?: string | null
  createdBy?: string | null
  isProbe?: boolean
}

export async function insertComplaintWithCase(
  tx: Tx,
  input: NewComplaint,
  now: Date,
  signal: AbortSignal,
): Promise<{ complaintId: string; number: string; caseId: string; caseNumber: string }> {
  await lockClosuresShared(tx)
  const caseNumbered = await nextEnforcementNumber(tx, 'EC', now, signal)
  const area = await enforcementAreaOf(tx, input.parcelId ?? null, caseNumbered.today)
  const caseId = await openPinnedCase(
    tx,
    COMPLAINT_OPENER,
    {
      number: caseNumbered.number,
      parcelId: input.parcelId ?? null,
      areaKey: area.areaKey,
      locationText: input.locationText,
      openedOn: caseNumbered.today,
    },
    signal,
    now,
  )
  const complaintNumbered = await nextEnforcementNumber(tx, 'CP', now, signal)
  const [row] = await tx
    .insert(complaints)
    .values({
      number: complaintNumbered.number,
      caseId,
      channel: input.channel,
      receivedOn: complaintNumbered.today,
      locationText: input.locationText,
      parcelId: input.parcelId ?? null,
      descriptionOriginal: input.description,
      complainantName: input.name ?? null,
      complainantEmail: input.email ?? null,
      complainantPhone: input.phone ?? null,
      createdBy: input.createdBy ?? null,
      isProbe: input.isProbe ?? false,
    })
    .returning({ id: complaints.id })
  if (input.parcelId !== undefined && input.parcelId !== null) {
    await linkRecordToParcel(
      tx,
      { recordKind: 'enforcement_case', recordId: caseId, parcelId: input.parcelId },
      signal,
    )
  }
  return {
    complaintId: row?.id ?? '',
    number: complaintNumbered.number,
    caseId,
    caseNumber: caseNumbered.number,
  }
}

export interface RecordedComplaint {
  number: string
  complaintId: string | null
  caseId: string | null
  heldComplaintId: string | null
}

function auditActorOf(channel: string, actor: Actor | null) {
  return channel === 'staff_entry' && actor !== null
    ? { kind: 'user' as const, userId: actor.userId }
    : { kind: 'system' as const, job: 'enforcement.public_complaint' }
}

async function recordWithCase(
  tx: Tx,
  complaint: NewComplaint,
  run: { now: Date; signal: AbortSignal; attachments?: ComplaintAttachments | undefined },
): Promise<RecordedComplaint & { complaintId: string; caseId: string }> {
  const created = await insertComplaintWithCase(tx, complaint, run.now, run.signal)
  if (run.attachments !== undefined && run.attachments.photos.length > 0) {
    await attachComplaintPhotos(
      tx,
      run.attachments.store,
      {
        caseId: created.caseId,
        photos: run.attachments.photos,
        actor: { kind: 'system', job: 'enforcement.public_complaint' },
      },
      run.signal,
    )
  }
  return {
    number: created.number,
    complaintId: created.complaintId,
    caseId: created.caseId,
    heldComplaintId: null,
  }
}

async function validated(
  db: Db,
  actor: Actor | null,
  input: ComplaintInput,
  signal: AbortSignal,
): Promise<Result<NewComplaint, 'forbidden' | 'invalid'>> {
  signal.throwIfAborted()
  const parsed = ComplaintSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  if (value.channel === 'staff_entry') {
    if (actor === null) return err('forbidden')
    const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
    if (!allowed.ok) return err('forbidden')
  }
  return ok({
    channel: value.channel,
    locationText: value.locationText,
    description: value.description,
    parcelId: value.parcelId ?? null,
    name: value.name ?? null,
    email: value.email ?? null,
    phone: value.phone ?? null,
    createdBy: value.channel === 'staff_entry' ? (actor?.userId ?? null) : null,
  })
}

async function auditRecorded(
  tx: Tx,
  who: { actor: Actor | null; channel: NewComplaint['channel'] },
  recorded: RecordedComplaint,
  signal: AbortSignal,
): Promise<void> {
  const held = recorded.heldComplaintId !== null
  await writeAudit(
    tx,
    {
      actor: auditActorOf(who.channel, who.actor),
      action: held ? 'enforcement.complaint_held' : 'enforcement.complaint_received',
      entityType: held ? 'held_complaint' : 'complaint',
      entityId: recorded.heldComplaintId ?? recorded.complaintId ?? '',
      after: { number: recorded.number, channel: who.channel, caseId: recorded.caseId },
    },
    signal,
  )
}

export async function submitComplaint(
  db: Db,
  actor: Actor | null,
  input: ComplaintInput,
  run: { signal: AbortSignal; now?: Date; attachments?: ComplaintAttachments },
): Promise<Result<RecordedComplaint, 'forbidden' | 'invalid'>> {
  const { signal } = run
  const complaint = await validated(db, actor, input, signal)
  if (!complaint.ok) return complaint
  const now = run.now ?? new Date()
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    const scope = { now, signal, attachments: run.attachments }
    const held = await holdIfBarred(tx, complaint.value, scope)
    const recorded: RecordedComplaint =
      held === null
        ? await recordWithCase(tx, complaint.value, scope)
        : { ...held, complaintId: null, caseId: null }
    await auditRecorded(tx, { actor, channel: complaint.value.channel }, recorded, signal)
    return ok(recorded)
  })
}

export async function recordComplaint(
  db: Db,
  actor: Actor | null,
  input: ComplaintInput,
  signal: AbortSignal,
  now: Date = new Date(),
  attachments?: ComplaintAttachments,
): Promise<
  Result<
    { complaintId: string; number: string; caseId: string },
    'forbidden' | 'invalid' | 'not_allowed_in_area'
  >
> {
  const complaint = await validated(db, actor, input, signal)
  if (!complaint.ok) return complaint
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    const today = await townToday(tx, now, signal)
    if ((await enforcementAreaOf(tx, complaint.value.parcelId ?? null, today)).barred) {
      return err('not_allowed_in_area')
    }
    const recorded = await recordWithCase(tx, complaint.value, { now, signal, attachments })
    await auditRecorded(tx, { actor, channel: complaint.value.channel }, recorded, signal)
    return ok({
      complaintId: recorded.complaintId,
      number: recorded.number,
      caseId: recorded.caseId,
    })
  })
}
