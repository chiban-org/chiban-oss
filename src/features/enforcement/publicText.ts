import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db, Tx } from '@/db/client'
import { complaints, enforcementCases } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { type DisclosureError, recordDisclosure } from '@/features/disclosure/overrides'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { townToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'

const TextSchema = z.object({
  complaintId: z.string().uuid(),
  text: z.string().trim().max(5000),
})

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

export async function setComplaintPublicText(
  db: Db,
  actor: Actor,
  input: z.input<typeof TextSchema>,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, 'forbidden' | 'empty' | 'invalid' | 'not_found'>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = TextSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  if (value.text === '') return err('empty')
  return await transactionResult(db, async (tx) => {
    const updated = await tx
      .update(complaints)
      .set({
        descriptionPublic: value.text,
        publicTextApprovedBy: actor.userId,
        publicTextApprovedAt: now,
      })
      .where(eq(complaints.id, value.complaintId))
      .returning({ id: complaints.id })
    if (updated.length === 0) return err('not_found')
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.public_text_set',
        entityType: 'complaint',
        entityId: value.complaintId,
        after: { textSha256: sha256(value.text) },
      },
      signal,
    )
    return ok(undefined)
  })
}

const PublishSchema = z.object({
  caseId: z.string().uuid(),
  summary: z.string().trim().max(1000),
})

const PUBLISH_GROUND = 'Published by staff'

type PublishError = 'forbidden' | 'empty' | 'invalid' | 'not_found' | 'complaint_text_unreviewed'

const DISCLOSE_ERRORS: Record<DisclosureError, PublishError> = {
  forbidden: 'forbidden',
  ground_required: 'invalid',
  summary_missing: 'empty',
  review_incomplete: 'complaint_text_unreviewed',
}

async function lockedCaseExists(tx: Tx, caseId: string): Promise<boolean> {
  await lockClosuresShared(tx)
  const [row] = await tx
    .select({ id: enforcementCases.id })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseId))
    .for('update')
  return row !== undefined
}

async function disclose(
  tx: Tx,
  actor: Actor,
  input: { caseId: string; disclosed: boolean; ground: string },
  scope: { signal: AbortSignal; now: Date },
): Promise<Result<void, DisclosureError>> {
  return await recordDisclosure(
    tx,
    actor,
    {
      case: { kind: 'enforcement_case', id: input.caseId },
      disclosed: input.disclosed,
      ground: input.ground,
      decidedOn: await townToday(tx, scope.now, scope.signal),
    },
    scope.signal,
    scope.now,
  )
}

export async function publishCase(
  db: Db,
  actor: Actor,
  input: z.input<typeof PublishSchema>,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, PublishError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = PublishSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  if (value.summary === '') return err('empty')
  return await transactionResult(db, async (tx) => {
    if (!(await lockedCaseExists(tx, value.caseId))) return err('not_found')
    await tx
      .update(enforcementCases)
      .set({ isPublic: true, publicSummary: value.summary, updatedAt: new Date() })
      .where(eq(enforcementCases.id, value.caseId))
    const disclosed = await disclose(
      tx,
      actor,
      { caseId: value.caseId, disclosed: true, ground: PUBLISH_GROUND },
      { signal, now },
    )
    if (!disclosed.ok) return err(DISCLOSE_ERRORS[disclosed.error])
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.case_published',
        entityType: 'enforcement_case',
        entityId: value.caseId,
        after: { summarySha256: sha256(value.summary) },
      },
      signal,
    )
    return ok(undefined)
  })
}

export async function unpublishCase(
  db: Db,
  actor: Actor,
  input: { caseId: string; ground: string },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, 'forbidden' | 'not_found' | 'ground_required'>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  if (input.ground.trim() === '') return err('ground_required')
  return await transactionResult(db, async (tx) => {
    if (!(await lockedCaseExists(tx, input.caseId))) return err('not_found')
    await tx
      .update(enforcementCases)
      .set({ isPublic: false, updatedAt: new Date() })
      .where(eq(enforcementCases.id, input.caseId))
    const withheld = await disclose(
      tx,
      actor,
      { caseId: input.caseId, disclosed: false, ground: input.ground },
      { signal, now },
    )
    if (!withheld.ok) return err(withheld.error === 'forbidden' ? 'forbidden' : 'ground_required')
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.case_unpublished',
        entityType: 'enforcement_case',
        entityId: input.caseId,
        after: { ground: input.ground.trim() },
      },
      signal,
    )
    return ok(undefined)
  })
}
