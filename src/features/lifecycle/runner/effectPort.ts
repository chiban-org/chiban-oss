import { and, asc, eq, inArray } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import type { ClockRow } from '@/features/clocks/adjustClock'
import type { DecisionFacts } from '@/features/clocks/startFacts'
import { refreshDisclosure } from '@/features/disclosure/refresh'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { EffectContext } from '@/features/lifecycle/effects/types'
import { parentLinkOf } from '@/features/lifecycle/links/caseLinks'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { appendCaseEvents, maxEventSeq } from '@/features/lifecycle/store/events'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import { afterCaseEvents } from './afterEvents'
import { runClockStep, startRuleClock } from './clockStep'
import { lockEmitTarget } from './emitTargetLock'
import type { DeciderRef } from './types'

export interface EffectMove {
  ref: CaseRef
  transitionId: string
  outcome: string | null
  fromCategory: StateCategory
  toCategory: StateCategory
  effectiveOn: CivilDate
  recordedBy: AnyActor
  lifecycle: Lifecycle
  recordedAt: Date
  decisionFacts: DecisionFacts
  viaLinkId?: string
  payload?: Readonly<Record<string, unknown>>
  decidedBy?: DeciderRef
}

const BY_LAW: DeciderRef = { kind: 'reserved', actor: 'operation_of_law' }

async function emitOn(
  tx: Tx,
  move: EffectMove,
  event: { target: CaseRef; eventKey: string; decisionFacts: DecisionFacts },
  signal: AbortSignal,
): Promise<void> {
  const { target, eventKey, decisionFacts } = event
  const row = await lockEmitTarget(tx, target)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'An emitted event needs a pinned case', {
      kind: target.kind,
      id: target.id,
    })
  }
  const emitted = await appendCaseEvents(
    tx,
    target,
    [{ key: eventKey, effectiveOn: move.effectiveOn, source: 'link', sourceId: move.transitionId }],
    move.recordedAt,
  )
  await runClockStep(
    tx,
    {
      ref: target,
      lifecycle: pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion),
      emitted,
      entered: null,
      decisionFacts,
      now: move.recordedAt,
    },
    signal,
  )
  await afterCaseEvents(tx, target, emitted, null, signal, move.recordedAt)
  await refreshDisclosure(tx, target, move.recordedAt, signal)
}

async function lockedOpenClock(tx: Tx, ref: CaseRef, ruleKey: string): Promise<ClockRow | null> {
  const open = await tx
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, ref.kind),
        eq(clocks.caseId, ref.id),
        eq(clocks.ruleKey, ruleKey),
        inArray(clocks.status, ['running', 'overdue']),
      ),
    )
    .orderBy(asc(clocks.createdAt), asc(clocks.id))
    .for('update')
  return open.at(-1) ?? null
}

async function parentOf(tx: Tx, ref: CaseRef): Promise<CaseRef | null> {
  const link = await parentLinkOf(tx, ref)
  return link === null ? null : { kind: link.toKind, id: link.toId }
}

export async function effectContextFor(
  tx: Tx,
  move: EffectMove,
  signal: AbortSignal,
): Promise<EffectContext> {
  return {
    case: move.ref,
    transitionId: move.transitionId,
    outcome: move.outcome,
    recordedAt: move.recordedAt,
    fromCategory: move.fromCategory,
    toCategory: move.toCategory,
    effectiveOn: move.effectiveOn,
    recordedBy: move.recordedBy,
    payload: move.payload ?? {},
    decidedBy: move.decidedBy ?? BY_LAW,
    parent: await parentOf(tx, move.ref),
    viaLinkId: move.viaLinkId,
    signal,
    lastEventSeq: await maxEventSeq(tx, move.ref),
    async openClock(ruleKey) {
      return await lockedOpenClock(tx, move.ref, ruleKey)
    },
    async startClock(ruleKey, startedByEventSeq) {
      return await startRuleClock(
        tx,
        {
          ref: move.ref,
          ruleKey,
          onDate: move.effectiveOn,
          startedByEventSeq,
          decisionFacts: move.decisionFacts,
          now: move.recordedAt,
        },
        signal,
      )
    },
    async emit(target, eventKey, decisionFacts = {}) {
      await emitOn(tx, move, { target, eventKey, decisionFacts }, signal)
    },
  }
}
