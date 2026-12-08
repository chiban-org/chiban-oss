import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import type { AnyActor } from '@/features/audit/actorRef'
import { hasNoCountedLength } from '@/features/clocks/undatedClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import {
  type CaseMoveOutcome,
  type CaseMoveRequest,
  moveCase,
} from '@/features/lifecycle/kinds/moveCase'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { caseTypeSettings } from '@/features/lifecycle/runner/caseSwitches'
import { resolvePurpose } from '@/features/lifecycle/runner/resolvePurpose'
import { type CaseRow, loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack, type Pack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule, Lifecycle } from '@/features/packs/schema'
import { TIME_STATEMENT_EVENT } from '@/features/rtk/recordsMoveEffects'
import type { CivilDate } from '@/types/civilDate'

export function requestRef(requestId: string): CaseRef {
  return { kind: 'records_request', id: requestId }
}

export function recordsLifecycleOf(pack: Pack = loadPack()): Lifecycle {
  const declared = (pack.lifecycles ?? []).filter((l) => l.caseKind === 'records_request')
  const key = declared[0]?.key
  const latest = declared
    .filter((l) => l.key === key)
    .reduce<Lifecycle | null>(
      (best, l) => (best === null || l.version > best.version ? l : best),
      null,
    )
  if (latest === null) {
    throw new AppError(ErrorIds.RTK_INVARIANT, 'The pack declares no records request lifecycle')
  }
  return latest
}

export function intakeResponseRule(lifecycle: Lifecycle, pack: Pack = loadPack()): ClockRule {
  const rule = (lifecycle.clockRules ?? [])
    .map((key) => ruleByKey(pack, key))
    .find(
      (r): r is ClockRule =>
        r.kind === 'clock' && r.startEvent !== TIME_STATEMENT_EVENT && !hasNoCountedLength(r),
    )
  if (rule === undefined) {
    throw new AppError(ErrorIds.RTK_INVARIANT, 'The records lifecycle binds no response clock', {
      lifecycle: lifecycle.key,
    })
  }
  return rule
}

export async function requestCaseRow(db: DbOrTx, requestId: string): Promise<CaseRow> {
  const row = await loadCaseRow(db, requestRef(requestId))
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
    throw new AppError(ErrorIds.RTK_INVARIANT, 'A records request has no lifecycle', { requestId })
  }
  return row
}

export async function offersMove(
  db: DbOrTx,
  requestId: string,
  wanted: { purpose: MovePurpose; outcome?: string },
  signal: AbortSignal,
): Promise<boolean> {
  const row = await requestCaseRow(db, requestId)
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey ?? '', row.lifecycleVersion ?? 0)
  const settings = await caseTypeSettings(db, row.ref, signal)
  const options = {
    ...settings,
    ...(wanted.outcome === undefined ? {} : { outcome: wanted.outcome }),
  }
  return resolvePurpose(lifecycle, row.state, wanted.purpose, options).ok
}

export async function lastMovedOn(db: DbOrTx, requestId: string): Promise<CivilDate | null> {
  const moves = (await caseTransitionsFor(db, requestRef(requestId))).filter(
    (t) => t.supersededBy === null,
  )
  return (moves.at(-1)?.effectiveOn as CivilDate | undefined) ?? null
}

export interface RequestMove {
  requestId: string
  purpose: MovePurpose
  effectiveOn: CivilDate
  outcome?: string
  kindInput?: unknown
}

export async function moveRequest(
  tx: Tx,
  actor: AnyActor,
  move: RequestMove,
  run: { signal: AbortSignal; now: Date },
): Promise<CaseMoveOutcome> {
  const request: CaseMoveRequest = {
    case: requestRef(move.requestId),
    purpose: move.purpose,
    effectiveOn: move.effectiveOn,
    ...(move.outcome === undefined ? {} : { outcome: move.outcome }),
    ...(move.kindInput === undefined ? {} : { kindInput: move.kindInput }),
  }
  const moved = await moveCase(tx, actor, request, run.signal, run.now)
  if (!moved.ok) {
    throw new AppError(ErrorIds.RTK_INVARIANT, 'A records request move was refused', {
      requestId: move.requestId,
      purpose: move.purpose,
      error: moved.error,
    })
  }
  return moved.value
}
