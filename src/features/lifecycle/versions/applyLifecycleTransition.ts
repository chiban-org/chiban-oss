import { and, asc, eq, sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import { applications, lifecycleTransitionsApplied } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { type AnyActor, actorLabel, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { hasCapability } from '@/features/authz/capabilities'
import { type CaseKind, isDiscardedDraft, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { caseTableOf, writeCaseState } from '@/features/lifecycle/store/caseRow'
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

interface CaseState {
  state: string
  discardedDraft: boolean
}

interface PinnedCase extends CaseState {
  id: string
  rowVersion: number
}

function engineCategory(target: Lifecycle, row: CaseState): StateCategory | null {
  if (row.state === PRE_FILING_STATE) return 'intake'
  const declared = target.states.some((s) => s.key === row.state)
  return row.discardedDraft && !declared ? 'closed_other' : null
}

function mappedState(map: Record<string, string>, state: string): string {
  return state === PRE_FILING_STATE ? state : (map[state] ?? state)
}

function categoryIn(target: Lifecycle, row: CaseState): StateCategory {
  return engineCategory(target, row) ?? stateOf(target, row.state).category
}

async function pinnedApplications(tx: Tx, t: LifecycleVersionTransition): Promise<PinnedCase[]> {
  const rows = await tx
    .select({
      id: applications.id,
      state: applications.state,
      receivedDate: applications.receivedDate,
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
  return rows.map((r) => ({
    id: r.id,
    state: r.state,
    rowVersion: r.rowVersion,
    discardedDraft: isDiscardedDraft(r),
  }))
}

async function pinnedCases(
  tx: Tx,
  kind: CaseKind,
  t: LifecycleVersionTransition,
): Promise<PinnedCase[]> {
  if (kind === 'application') return await pinnedApplications(tx, t)
  const table = caseTableOf(kind)
  const rows = await tx
    .select({ id: table.id, state: table.state, rowVersion: table.rowVersion })
    .from(table)
    .where(and(eq(table.lifecycleKey, t.lifecycleKey), eq(table.lifecycleVersion, t.fromVersion)))
    .orderBy(asc(table.id))
    .for('update')
  return rows.map((r) => {
    if (r.state === null) {
      throw new AppError(ErrorIds.DB_INVARIANT, 'A pinned case has no state', { kind, id: r.id })
    }
    return { id: r.id, state: r.state, rowVersion: r.rowVersion, discardedDraft: false }
  })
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
  const declared = new Set(target.states.map((s) => s.key))
  return await transactionResult<{ affected: number }, ApplyLifecycleError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const claimed = await tx
      .insert(lifecycleTransitionsApplied)
      .values({ id: t.id, appliedBy: actorLabel(actor), affected: 0 })
      .onConflictDoNothing()
      .returning({ id: lifecycleTransitionsApplied.id })
    if (claimed.length === 0) return err('already_applied')
    const cases = await pinnedCases(tx, target.caseKind, t)
    const next = (c: CaseState) => ({ ...c, state: mappedState(map, c.state) })
    const unmapped = [
      ...new Set(
        cases
          .map(next)
          .filter((c) => engineCategory(target, c) === null && !declared.has(c.state))
          .map((c) => c.state),
      ),
    ]
    if (unmapped.length > 0) return err({ unmappedStates: unmapped.sort() })
    for (const row of cases) {
      const moved = next(row)
      const ref = { kind: target.caseKind, id: row.id }
      await writeCaseState(tx, ref, {
        state: moved.state,
        stateCategory: categoryIn(target, moved),
        rowVersion: row.rowVersion + 1,
      })
      await tx.execute(
        sql`update ${caseTableOf(ref.kind)} set lifecycle_version = ${t.toVersion} where id = ${row.id}`,
      )
      await writeAudit(
        tx,
        {
          actor: toAuditActor(actor),
          action: 'lifecycle.version_applied',
          entityType: ref.kind,
          entityId: row.id,
          before: { lifecycleVersion: t.fromVersion, state: row.state },
          after: { lifecycleVersion: t.toVersion, state: moved.state, transition: t.id },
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
