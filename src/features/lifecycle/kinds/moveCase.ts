import type { Tx } from '@/db/client'
import type { AnyActor } from '@/features/audit/actorRef'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linksOf, parentLinkOf } from '@/features/lifecycle/links/caseLinks'
import { parentLinkThrough } from '@/features/lifecycle/links/childMoves'
import { deciderFor } from '@/features/lifecycle/panel/moveDecider'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { type MovePurpose, PERSONLESS_PURPOSES } from '@/features/lifecycle/purposes'
import { caseTypeSettings } from '@/features/lifecycle/runner/caseSwitches'
import { lockEmitTarget } from '@/features/lifecycle/runner/emitTargetLock'
import { resolvePurpose } from '@/features/lifecycle/runner/resolvePurpose'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { DeciderRef, MoveError } from '@/features/lifecycle/runner/types'
import { type CaseRow, loadCaseRow, lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { townToday } from '@/features/town/today'
import { lockVestingPartners } from '@/features/vesting/partnerLocks'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { applicationPayload } from './applicationPayloads'

export interface CaseMoveRequest {
  case: CaseRef
  purpose: MovePurpose
  expectedRowVersion?: number
  effectiveOn?: CivilDate
  outcome?: string
  payload?: Record<string, unknown>
  decidedBy?: DeciderRef
  kindInput?: unknown
}

export interface CaseMoveOutcome {
  state: string
  rowVersion: number
  transitionId: string
}

export type CaseMoveError = 'not_found' | 'no_transition' | 'ambiguous_transition' | MoveError

async function emitTarget(tx: Tx, ref: CaseRef, link: unknown): Promise<CaseRef | null> {
  if (typeof link === 'string') {
    const open = (await linksOf(tx, ref)).filter((l) => l.linkKind === link && l.endedOn === null)
    const found = open.at(-1)
    if (found !== undefined) {
      const outward = found.fromKind === ref.kind && found.fromId === ref.id
      return outward
        ? { kind: found.toKind, id: found.toId }
        : { kind: found.fromKind, id: found.fromId }
    }
  }
  const parent = await parentLinkOf(tx, ref)
  return parent === null ? null : { kind: parent.toKind, id: parent.toId }
}

async function parentTargets(
  tx: Tx,
  ref: CaseRef,
  transition: LifecycleTransition,
): Promise<CaseRef[]> {
  const targets: CaseRef[] = []
  for (const effect of transition.effects ?? []) {
    if (effect.type === 'move_parent' && typeof effect.link === 'string') {
      const found = await parentLinkThrough(tx, ref, effect.link)
      if (found !== null) targets.push(found.parent)
    }
    if (effect.type === 'emit_on_parent') {
      const target = await emitTarget(tx, ref, effect.link)
      if (target !== null) targets.push(target)
    }
  }
  return targets
}

export async function lockParentFirst(
  tx: Tx,
  ref: CaseRef,
  transition: LifecycleTransition,
): Promise<void> {
  for (const target of await parentTargets(tx, ref, transition)) {
    await lockEmitTarget(tx, target)
  }
}

function moveActorOf(actor: AnyActor): string {
  if (actor.kind === 'system') return 'operation_of_law'
  return actor.kind === 'public' ? 'applicant' : 'official'
}

async function deciderOf(
  tx: Tx,
  actor: AnyActor,
  request: CaseMoveRequest,
  transition: LifecycleTransition,
): Promise<DeciderRef> {
  if (request.decidedBy !== undefined) return request.decidedBy
  if (actor.kind === 'system') return { kind: 'reserved', actor: 'operation_of_law' }
  if (actor.kind === 'public') return { kind: 'reserved', actor: 'applicant' }
  return await deciderFor(tx, actor, transition, request.payload)
}

async function resolved(
  tx: Tx,
  request: CaseMoveRequest,
  row: CaseRow,
  by: { actor: AnyActor; signal: AbortSignal },
): Promise<Result<LifecycleTransition, CaseMoveError>> {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) return err('not_found')
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const settings = await caseTypeSettings(tx, request.case, by.signal)
  const options = {
    ...settings,
    ...(request.outcome === undefined ? {} : { outcome: request.outcome }),
  }
  const first = resolvePurpose(lifecycle, row.state, request.purpose, options)
  if (first.ok || first.error !== 'ambiguous_transition') return first
  return resolvePurpose(lifecycle, row.state, request.purpose, {
    ...options,
    actor: moveActorOf(by.actor),
  })
}

async function lockedForMove(
  tx: Tx,
  actor: AnyActor,
  request: CaseMoveRequest,
  signal: AbortSignal,
): Promise<Result<{ row: CaseRow; transition: LifecycleTransition }, CaseMoveError>> {
  const seen = await loadCaseRow(tx, request.case)
  if (seen === null) return err('not_found')
  const planned = await resolved(tx, request, seen, { actor, signal })
  if (!planned.ok) return planned
  await lockParentFirst(tx, request.case, planned.value)
  await lockVestingPartners(tx, request.case)
  const row = await lockCaseRow(tx, request.case)
  if (row === null) return err('not_found')
  if (row.state !== seen.state || row.lifecycleVersion !== seen.lifecycleVersion) {
    return err('stale_version')
  }
  return ok({ row, transition: planned.value })
}

export async function moveCase(
  tx: Tx,
  actor: AnyActor,
  request: CaseMoveRequest,
  signal: AbortSignal,
  now: Date,
): Promise<Result<CaseMoveOutcome, CaseMoveError>> {
  await lockClosuresShared(tx)
  if (request.case.kind === 'application') return err('invalid_transition')
  if (actor.kind !== 'system' && PERSONLESS_PURPOSES.includes(request.purpose)) {
    return err('forbidden')
  }
  const locked = await lockedForMove(tx, actor, request, signal)
  if (!locked.ok) return locked
  const { row, transition } = locked.value
  const effectiveOn = request.effectiveOn ?? (await townToday(tx, now, signal))
  const moved = await runMove(
    tx,
    {
      case: request.case,
      transitionKey: transition.key,
      expectedRowVersion: request.expectedRowVersion ?? row.rowVersion,
      payload: applicationPayload(transition, {
        effectiveOn,
        ...(request.outcome === undefined ? {} : { outcome: request.outcome }),
        ...(request.payload === undefined ? {} : { payload: request.payload }),
      }),
      effectiveOn,
      decidedBy: await deciderOf(tx, actor, request, transition),
      recordedBy: actor,
      ...(request.kindInput === undefined ? {} : { kindInput: request.kindInput }),
    },
    signal,
    now,
  )
  if (!moved.ok) return moved
  return ok({
    state: moved.value.toState ?? row.state,
    rowVersion: moved.value.rowVersion,
    transitionId: moved.value.transitionId,
  })
}
