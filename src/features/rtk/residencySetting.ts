import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { townSettings } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { residencyRule } from '@/features/rtk/residency'
import { err, ok, type Result } from '@/types/result'

export async function setResidencyStatementRequired(
  db: Db,
  actor: Actor,
  required: boolean,
  signal: AbortSignal,
): Promise<Result<void, 'forbidden' | 'no_residency_rule'>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
  if (!allowed.ok) return err('forbidden')
  if (residencyRule() === null) return err('no_residency_rule')
  return await transactionResult(db, async (tx) => {
    const [before] = await tx
      .select({ required: townSettings.requireResidencyStatement })
      .from(townSettings)
      .where(eq(townSettings.id, 1))
      .for('update')
    await tx
      .update(townSettings)
      .set({ requireResidencyStatement: required })
      .where(eq(townSettings.id, 1))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'town_settings.residency_statement',
        entityType: 'town_settings',
        entityId: '1',
        before: { required: before?.required ?? false },
        after: { required },
      },
      signal,
    )
    return ok(undefined)
  })
}
