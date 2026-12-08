import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import type { AnyActor } from '@/features/audit/actorRef'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { type CaseMoveError, moveCase } from '@/features/lifecycle/kinds/moveCase'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { Lifecycle, LinkKind } from '@/features/packs/schema'
import { shapeOf } from '@/features/packs/schema/linkKindFields'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const UNOPENED_ROW_VERSION = 0

export function inspectionLifecycleOf(pack: Pack = loadPack()): Lifecycle {
  const declared = (pack.lifecycles ?? []).filter((l) => l.caseKind === 'inspection')
  const key = declared[0]?.key
  const latest = declared
    .filter((l) => l.key === key)
    .reduce<Lifecycle | null>(
      (best, l) => (best === null || l.version > best.version ? l : best),
      null,
    )
  if (latest === null) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The pack declares no inspection lifecycle')
  }
  return latest
}

export function inspectionLinkKindOf(pack: Pack = loadPack()): LinkKind {
  const kind = (pack.linkKinds ?? []).find(
    (k) => shapeOf(k) === 'child' && k.from === 'inspection' && k.to === 'application',
  )
  if (kind === undefined) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The pack declares no inspection link')
  }
  return kind
}

export function pinnedInspectionColumns(): {
  state: string
  stateCategory: StateCategory
  lifecycleKey: string
  lifecycleVersion: number
  rowVersion: number
} {
  const lifecycle = inspectionLifecycleOf()
  return {
    state: PRE_FILING_STATE,
    stateCategory: 'intake',
    lifecycleKey: lifecycle.key,
    lifecycleVersion: lifecycle.version,
    rowVersion: UNOPENED_ROW_VERSION,
  }
}

export async function openInspectionCase(
  tx: Tx,
  actor: AnyActor,
  input: { inspectionId: string; applicationId: string; onDate: CivilDate; now: Date },
  signal: AbortSignal,
): Promise<void> {
  const ref: CaseRef = { kind: 'inspection', id: input.inspectionId }
  await linkInspection(tx, input.inspectionId, input.applicationId, input.onDate)
  const opened = await openCase(
    tx,
    actor,
    { case: ref, onDate: input.onDate, expectedRowVersion: UNOPENED_ROW_VERSION },
    signal,
    input.now,
  )
  if (!opened.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A new inspection did not open', {
      inspectionId: input.inspectionId,
      error: opened.error,
    })
  }
}

export function inspectionPin(): { lifecycleKey: string; lifecycleVersion: number } {
  const lifecycle = inspectionLifecycleOf()
  return { lifecycleKey: lifecycle.key, lifecycleVersion: lifecycle.version }
}

export async function linkInspection(
  tx: Tx,
  inspectionId: string,
  applicationId: string,
  on: CivilDate,
): Promise<void> {
  await linkCases(tx, {
    linkKind: inspectionLinkKindOf().key,
    from: { kind: 'inspection', id: inspectionId },
    to: { kind: 'application', id: applicationId },
    targetTransitionId: null,
    createdOn: on,
  })
}

export interface InspectionMove {
  inspectionId: string
  purpose: MovePurpose
  outcome?: string
  effectiveOn: CivilDate
  now: Date
  payload?: Record<string, unknown>
}

export type InspectionMoveError = 'forbidden' | 'stale_version' | 'not_moveable'

const NOT_MOVEABLE: readonly CaseMoveError[] = ['no_transition', 'invalid_transition', 'not_found']

export async function moveInspection(
  tx: Tx,
  actor: AnyActor,
  move: InspectionMove,
  signal: AbortSignal,
): Promise<Result<{ state: string }, InspectionMoveError>> {
  const moved = await moveCase(
    tx,
    actor,
    {
      case: { kind: 'inspection', id: move.inspectionId },
      purpose: move.purpose,
      ...(move.outcome === undefined ? {} : { outcome: move.outcome }),
      effectiveOn: move.effectiveOn,
      ...(move.payload === undefined ? {} : { payload: move.payload }),
    },
    signal,
    move.now,
  )
  if (moved.ok) return ok({ state: moved.value.state })
  if (moved.error === 'forbidden' || moved.error === 'stale_version') return err(moved.error)
  if (NOT_MOVEABLE.includes(moved.error)) return err('not_moveable')
  throw new AppError(ErrorIds.DB_INVARIANT, 'An inspection move was refused', {
    inspectionId: move.inspectionId,
    purpose: move.purpose,
    error: moved.error,
  })
}

export function isOpenInspection(row: { stateCategory: string }): boolean {
  return row.stateCategory === 'intake' || row.stateCategory === 'open'
}
