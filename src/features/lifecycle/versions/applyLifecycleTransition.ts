import { and, asc, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { applications, lifecycleTransitionsApplied } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { type AnyActor, actorLabel, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { hasCapability } from '@/features/authz/capabilities'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { err, ok, type Result } from '@/types/result'

export interface LifecycleVersionTransition {
  id: string
  lifecycleKey: string
  fromVersion: number
  toVersion: number
}

export type ApplyLifecycleError = 'already_applied' | 'forbidden' | { unmappedStates: string[] }

function stateMap(target: Lifecycle, fromVersion: number): Record<string, string> {
  return target.lifecycleTransitions?.find((m) => m.fromVersion === fromVersion)?.states ?? {}
}

function mappedState(map: Record<string, string>, state: string): string {
  return state === PRE_FILING_STATE ? state : (map[state] ?? state)
}

function categoryIn(target: Lifecycle, state: string): StateCategory {
  return state === PRE_FILING_STATE ? 'intake' : stateOf(target, state).category
}

export async function applyLifecycleTransition(
  db: Db,
  actor: AnyActor,
  t: LifecycleVersionTransition,
  signal: AbortSignal,
  pack: Pack = loadPack(),
): Promise<Result<{ affected: number }, ApplyLifecycleError>> {
  signal.throwIfAborted()
  if (actor.kind !== 'system' && !(await hasCapability(db, actor.userId, 'config.edit', signal))) {
    return err('forbidden')
  }
  const target = pinnedLifecycle(pack, t.lifecycleKey, t.toVersion)
  const map = stateMap(target, t.fromVersion)
  const declared = new Set([PRE_FILING_STATE, ...target.states.map((s) => s.key)])
  return await transactionResult<{ affected: number }, ApplyLifecycleError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const claimed = await tx
      .insert(lifecycleTransitionsApplied)
      .values({ id: t.id, appliedBy: actorLabel(actor), affected: 0 })
      .onConflictDoNothing()
      .returning({ id: lifecycleTransitionsApplied.id })
    if (claimed.length === 0) return err('already_applied')
    const cases = await tx
      .select({
        id: applications.id,
        state: applications.state,
        rowVersion: applications.rowVersion,
      })
      .from(applications)
      .where(
        and(
          eq(applications.lifecycleKey, t.lifecycleKey),
          eq(applications.lifecycleVersion, t.fromVersion),
        ),
      )
      .orderBy(asc(applications.id))
      .for('update')
    const unmapped = [
      ...new Set(cases.map((c) => mappedState(map, c.state)).filter((s) => !declared.has(s))),
    ]
    if (unmapped.length > 0) return err({ unmappedStates: unmapped.sort() })
    for (const row of cases) {
      const next = mappedState(map, row.state)
      await tx
        .update(applications)
        .set({
          state: next,
          stateCategory: categoryIn(target, next),
          lifecycleVersion: t.toVersion,
          rowVersion: row.rowVersion + 1,
          updatedAt: new Date(),
        })
        .where(eq(applications.id, row.id))
      await writeAudit(
        tx,
        {
          actor: toAuditActor(actor),
          action: 'lifecycle.version_applied',
          entityType: 'application',
          entityId: row.id,
          before: { lifecycleVersion: t.fromVersion, state: row.state },
          after: { lifecycleVersion: t.toVersion, state: next, transition: t.id },
        },
        signal,
      )
    }
    await tx
      .update(lifecycleTransitionsApplied)
      .set({ affected: cases.length })
      .where(eq(lifecycleTransitionsApplied.id, t.id))
    return ok({ affected: cases.length })
  })
}
