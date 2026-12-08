import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { enforcementCases, PROVISION_KINDS, violationFindings } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { nowAfterLastMove, offersPurpose } from '@/features/enforcement/caseLifecycle'
import { provisionKindOpenFor } from '@/features/enforcement/provisionKindCutoff'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { civilDateSchema } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { townToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'

const FindingSchema = z.object({
  caseId: z.string().uuid(),
  provisionKind: z.enum(PROVISION_KINDS),
  provisionRef: z.string().trim().min(1).max(300),
  facts: z.string().trim().min(1).max(5000),
  inspectionDate: civilDateSchema,
})

export type FindingInput = z.input<typeof FindingSchema>

const FINDING_CATEGORIES: readonly StateCategory[] = ['open', 'active']

export async function recordFinding(
  db: Db,
  actor: Actor,
  input: FindingInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<
  Result<
    { findingId: string },
    'forbidden' | 'invalid' | 'not_found' | 'case_not_investigating' | 'building_code_not_enforced'
  >
> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = FindingSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    const [row] = await tx
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, value.caseId))
      .for('update')
    if (row === undefined) return err('not_found')
    if (!FINDING_CATEGORIES.includes(row.stateCategory)) {
      return err('case_not_investigating')
    }
    if (
      value.provisionKind === 'building_code' &&
      !(await provisionKindOpenFor(tx, 'building_code', row.createdAt, signal))
    ) {
      return err('building_code_not_enforced')
    }
    const today = await townToday(tx, now, signal)
    const [finding] = await tx
      .insert(violationFindings)
      .values({
        caseId: value.caseId,
        provisionKind: value.provisionKind,
        provisionRef: value.provisionRef,
        facts: value.facts,
        inspectionDate: value.inspectionDate,
        foundOn: today,
        foundBy: actor.userId,
      })
      .returning({ id: violationFindings.id })
    if (offersPurpose(row, 'find_violation')) {
      const moved = await moveCase(
        tx,
        actor,
        { case: { kind: 'enforcement_case', id: value.caseId }, purpose: 'find_violation' },
        signal,
        await nowAfterLastMove(tx, value.caseId, now, signal),
      )
      if (!moved.ok) {
        throw new AppError(ErrorIds.DB_INVARIANT, 'The finding could not move the case', {
          error: moved.error,
        })
      }
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.finding_recorded',
        entityType: 'enforcement_case',
        entityId: value.caseId,
        after: { findingId: finding?.id, provisionKind: value.provisionKind },
      },
      signal,
    )
    return ok({ findingId: finding?.id ?? '' })
  })
}
