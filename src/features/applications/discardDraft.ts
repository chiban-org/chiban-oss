import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { hasCapability } from '@/features/authz/capabilities'
import { DISCARDED_DRAFT_STATE, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { isActiveParty } from '@/features/projects/access'
import { applyOutcomeSeries } from '@/features/records/assignments'
import { townToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'

export interface DiscardedDraft {
  state: string
  substep: null
  rowVersion: number
}

async function mayDiscard(
  tx: Tx,
  actor: AnyActor,
  projectId: string | null,
  signal: AbortSignal,
): Promise<boolean> {
  if (actor.kind === 'system') return false
  if (await hasCapability(tx, actor.userId, 'application.manage', signal)) return true
  return projectId !== null && (await isActiveParty(tx, actor.userId, projectId))
}

export async function discardDraft(
  tx: Tx,
  actor: AnyActor,
  input: { applicationId: string; expectedRowVersion: number },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<
  Result<DiscardedDraft, 'forbidden' | 'not_found' | 'stale_version' | 'invalid_transition'>
> {
  signal.throwIfAborted()
  const row = await lockCaseRow(tx, { kind: 'application', id: input.applicationId })
  if (row === null) return err('not_found')
  if (!(await mayDiscard(tx, actor, row.projectId, signal))) return err('forbidden')
  if (row.rowVersion !== input.expectedRowVersion) return err('stale_version')
  if (row.state !== PRE_FILING_STATE) return err('invalid_transition')
  const [before] = await tx
    .select({ substep: applications.substep })
    .from(applications)
    .where(eq(applications.id, input.applicationId))
  const rowVersion = row.rowVersion + 1
  await tx
    .update(applications)
    .set({
      state: DISCARDED_DRAFT_STATE,
      stateCategory: 'closed_other',
      substep: null,
      rowVersion,
      updatedAt: new Date(),
    })
    .where(eq(applications.id, input.applicationId))
  await applyOutcomeSeries(
    tx,
    input.applicationId,
    'withdrawn',
    await townToday(tx, now, signal),
    signal,
  )
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'application.transition',
      entityType: 'application',
      entityId: input.applicationId,
      before: { state: PRE_FILING_STATE, substep: before?.substep ?? null },
      after: { state: DISCARDED_DRAFT_STATE },
    },
    signal,
  )
  return ok({ state: DISCARDED_DRAFT_STATE, substep: null, rowVersion })
}
