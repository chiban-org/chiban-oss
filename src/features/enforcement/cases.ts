import { and, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import type { Db, Tx } from '@/db/client'
import { complaints, enforcementCases } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { enforcementAreaOf } from '@/features/areas/enforcementArea'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { openPinnedCase } from '@/features/enforcement/caseLifecycle'
import { nextEnforcementNumber } from '@/features/enforcement/numbering'
import { caseJustOpenedBy, lockCaseOpening } from '@/features/enforcement/openCaseReuse'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { linkRecordToParcel } from '@/features/parcels/recordLinks'
import { err, ok, type Result } from '@/types/result'

const OpenCaseSchema = z.object({
  parcelId: z.string().uuid().optional(),
  locationText: z.string().trim().min(1).max(300),
  complaintIds: z.array(z.string().uuid()).max(50).optional(),
})

export type OpenCaseInput = z.input<typeof OpenCaseSchema>

export async function lockCase(tx: Tx, caseId: string): Promise<void> {
  await tx
    .select({ id: enforcementCases.id })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseId))
    .for('update')
}

export async function openCaseIn(
  tx: Tx,
  actor: Actor,
  value: {
    parcelId?: string | undefined
    locationText: string
    complaintIds?: string[] | undefined
  },
  at: { now: Date; signal: AbortSignal },
): Promise<Result<{ caseId: string; number: string }, 'not_allowed_in_area'>> {
  const { now, signal } = at
  const { number, today } = await nextEnforcementNumber(tx, 'EC', now, signal)
  const area = await enforcementAreaOf(tx, value.parcelId ?? null, today)
  if (area.barred) return err('not_allowed_in_area')
  const caseId = await openPinnedCase(
    tx,
    actor,
    {
      number,
      parcelId: value.parcelId ?? null,
      areaKey: area.areaKey,
      locationText: value.locationText,
      openedOn: today,
      assignedTo: actor.userId,
    },
    signal,
    now,
  )
  if (value.parcelId !== undefined) {
    await linkRecordToParcel(
      tx,
      { recordKind: 'enforcement_case', recordId: caseId, parcelId: value.parcelId },
      signal,
    )
  }
  if (value.complaintIds !== undefined && value.complaintIds.length > 0) {
    await tx
      .update(complaints)
      .set({ caseId })
      .where(and(inArray(complaints.id, value.complaintIds), isNull(complaints.caseId)))
  }
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'enforcement.case_opened',
      entityType: 'enforcement_case',
      entityId: caseId,
      after: { number, locationText: value.locationText },
    },
    signal,
  )
  return ok({ caseId, number })
}

export async function openEnforcementCase(
  db: Db,
  actor: Actor,
  input: OpenCaseInput,
  signal: AbortSignal,
  now: Date = new Date(),
  options: { reuseWithinSeconds?: number } = {},
): Promise<
  Result<{ caseId: string; number: string }, 'forbidden' | 'invalid' | 'not_allowed_in_area'>
> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = OpenCaseSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    if (options.reuseWithinSeconds !== undefined) {
      await lockCaseOpening(tx, actor, value)
      const repeated = await caseJustOpenedBy(tx, actor, value, options.reuseWithinSeconds)
      if (repeated !== null) return ok(repeated)
    }
    return await openCaseIn(tx, actor, value, { now, signal })
  })
}

export {
  type CloseCaseInput,
  closeCase,
  moveEnforcementCase,
  type SetStatusError,
} from '@/features/enforcement/caseMoves'
