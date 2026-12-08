import { and, eq, isNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { boards } from '@/db/schema'
import { isProjectParty } from '@/features/access/queries'
import { hasCapability } from '@/features/authz/capabilities'
import { isDisqualifiedOn } from '@/features/lifecycle/disqualifications/checks'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'
import { linkKindOf, openLinkBetween } from '@/features/lifecycle/links/caseLinks'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { type CaseRow, loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { ENDING_ROLES } from '@/features/portal/endApplication'
import { deciderFits, type RecorderPath } from './moveChecks'
import type { MoveInput } from './types'

async function activeBoardKind(tx: Tx, boardId: string): Promise<string | null> {
  const [board] = await tx
    .select({ kind: boards.kind })
    .from(boards)
    .where(and(eq(boards.id, boardId), isNull(boards.archivedAt)))
  return board?.kind ?? null
}

async function childEffectIsReal(
  tx: Tx,
  input: MoveInput,
  transition: LifecycleTransition,
): Promise<boolean> {
  const via = input.via
  if (via === undefined || (await loadCaseRow(tx, via.child)) === null) return false
  const link = await openLinkBetween(tx, via.linkId, via.child, input.case)
  if (link === null) return false
  if (transition.reopens === true && linkKindOf(link.linkKind)?.mayReopen !== true) return false
  return (await caseTransitionsFor(tx, via.child)).some((t) => t.id === via.childTransitionId)
}

async function deciderAdmitted(tx: Tx, input: MoveInput, t: LifecycleTransition): Promise<boolean> {
  const boardKind =
    input.decidedBy.kind === 'body' ? await activeBoardKind(tx, input.decidedBy.boardId) : null
  const roles = (loadPack().lifecycleRoles ?? []).map((r) => r.key)
  if (!deciderFits(t, input.decidedBy, boardKind, roles)) return false
  if (input.decidedBy.kind !== 'person') return true
  return !(await isDisqualifiedOn(tx, input.case, input.decidedBy.userId, input.effectiveOn))
}

async function staffMayRecord(
  tx: Tx,
  input: MoveInput,
  t: LifecycleTransition,
  signal: AbortSignal,
): Promise<boolean> {
  if (input.recordedBy.kind !== 'staff') return false
  const hook = CASE_KIND_HOOKS[input.case.kind]
  const capability = hook?.recorderCapability?.(t) ?? STEP_TYPES[t.action.type].capability
  const byKind = hook?.decidesStaffPermission?.(t) === true
  if (!byKind && !(await hasCapability(tx, input.recordedBy.userId, capability, signal))) {
    return false
  }
  return await deciderAdmitted(tx, input, t)
}

export async function recorderAdmitted(
  tx: Tx,
  path: RecorderPath,
  scope: { input: MoveInput; transition: LifecycleTransition; row: CaseRow },
  signal: AbortSignal,
): Promise<boolean> {
  const { input, transition, row } = scope
  if (path === 'system_by_law' || path === 'system_engine') return true
  if (path === 'system_child') {
    if (!(await childEffectIsReal(tx, input, transition))) return false
    return input.decidedBy.kind === 'reserved' || (await deciderAdmitted(tx, input, transition))
  }
  if (path === 'staff') return await staffMayRecord(tx, input, transition, signal)
  if (path === 'applicant' && input.recordedBy.kind === 'public' && row.projectId !== null) {
    return await isProjectParty(
      tx,
      input.recordedBy,
      row.projectId,
      [...ENDING_ROLES.withdraw],
      signal,
    )
  }
  return false
}
