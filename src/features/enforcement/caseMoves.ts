import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import { type EnforcementStatus, enforcementCases } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { nowAfterLastMove } from '@/features/enforcement/caseLifecycle'
import { type CaseBlock, caseMoveBlock } from '@/features/enforcement/caseMoveChecks'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { ENFORCEMENT_CASE_OWNERS } from '@/features/lifecycle/kinds/enforcementCase'
import { type CaseMoveError, moveCase } from '@/features/lifecycle/kinds/moveCase'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { ENGINE_ONLY_PURPOSES, type MovePurpose } from '@/features/lifecycle/purposes'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type SetStatusError =
  | 'forbidden'
  | 'not_found'
  | 'invalid_transition'
  | 'stale_version'
  | 'date_out_of_range'
  | CaseBlock

const STAFF_MOVE_ERRORS: Partial<Record<CaseMoveError, SetStatusError>> = {
  forbidden: 'forbidden',
  not_found: 'not_found',
  stale_version: 'stale_version',
  date_out_of_range: 'date_out_of_range',
}

function staffRecorded(purpose: MovePurpose): boolean {
  if (ENGINE_ONLY_PURPOSES.includes(purpose)) return false
  return purpose === 'close' || !ENFORCEMENT_CASE_OWNERS.has(purpose)
}

async function purposeTo(tx: Tx, ref: CaseRef, to: string): Promise<MovePurpose | null> {
  const row = await loadCaseRow(tx, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const found = lifecycle.transitions.find(
    (t) =>
      t.purpose !== undefined &&
      t.to === to &&
      [t.from].flat().includes(row.state) &&
      staffRecorded(t.purpose),
  )
  return found?.purpose ?? null
}

interface StaffCaseMove {
  ref: CaseRef
  purpose: MovePurpose
  expectedRowVersion: number
  effectiveOn?: CivilDate
  kindInput?: unknown
}

async function staffMove(
  tx: Tx,
  actor: Actor,
  move: StaffCaseMove,
  signal: AbortSignal,
  now: Date,
): Promise<Result<{ state: string; rowVersion: number }, SetStatusError>> {
  const moved = await moveCase(
    tx,
    actor,
    {
      case: move.ref,
      purpose: move.purpose,
      expectedRowVersion: move.expectedRowVersion,
      ...(move.effectiveOn === undefined ? {} : { effectiveOn: move.effectiveOn }),
      ...(move.kindInput === undefined ? {} : { kindInput: move.kindInput }),
    },
    signal,
    now,
  )
  if (moved.ok) return ok({ state: moved.value.state, rowVersion: moved.value.rowVersion })
  if (moved.error === 'condition_unmet') {
    const block = await caseMoveBlock(tx, move.ref.id, move.purpose, move.kindInput)
    return err(block ?? 'invalid_transition')
  }
  return err(STAFF_MOVE_ERRORS[moved.error] ?? 'invalid_transition')
}

async function statusOf(tx: Tx, caseId: string): Promise<EnforcementStatus> {
  const [row] = await tx
    .select({ status: enforcementCases.status })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseId))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'The moved case is gone')
  return row.status
}

export async function setCaseStatus(
  db: Db,
  actor: Actor,
  input: { caseId: string; to: EnforcementStatus; reason?: string; expectedRowVersion: number },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ status: EnforcementStatus; rowVersion: number }, SetStatusError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  return await transactionResult(db, async (tx) => {
    const ref: CaseRef = { kind: 'enforcement_case', id: input.caseId }
    if ((await loadCaseRow(tx, ref)) === null) return err('not_found')
    const purpose = await purposeTo(tx, ref, input.to)
    if (purpose === null) return err('invalid_transition')
    const moved = await staffMove(
      tx,
      actor,
      {
        ref,
        purpose,
        expectedRowVersion: input.expectedRowVersion,
        kindInput: { closureReason: input.reason ?? '' },
      },
      signal,
      await nowAfterLastMove(tx, input.caseId, now, signal),
    )
    if (!moved.ok) return moved
    return ok({ status: await statusOf(tx, input.caseId), rowVersion: moved.value.rowVersion })
  })
}

export interface CloseCaseInput {
  caseId: string
  expectedRowVersion: number
  reason: string
  closedOn: CivilDate
}

export async function closeCase(
  db: Db,
  actor: Actor,
  input: CloseCaseInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ rowVersion: number }, SetStatusError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  return await transactionResult(db, async (tx) => {
    const moved = await staffMove(
      tx,
      actor,
      {
        ref: { kind: 'enforcement_case', id: input.caseId },
        purpose: 'close',
        expectedRowVersion: input.expectedRowVersion,
        effectiveOn: input.closedOn,
        kindInput: { closureReason: input.reason },
      },
      signal,
      now,
    )
    return moved.ok ? ok({ rowVersion: moved.value.rowVersion }) : moved
  })
}
