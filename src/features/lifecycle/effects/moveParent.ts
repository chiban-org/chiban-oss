import { invokeLinked } from '@/features/lifecycle/links/childMoves'
import {
  lockParentFirst,
  parentLinkThrough,
  transitionOnCase,
} from '@/features/lifecycle/links/parentLocks'
import { pinnedLifecycle, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import { admissibleRange, rangeScopeOf } from '@/features/lifecycle/runner/dateRange'
import { lockEmitTarget } from '@/features/lifecycle/runner/emitTargetLock'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { loadPack } from '@/features/packs/loadPack'
import { RESERVED_ACTORS, type ReservedActor } from '@/features/packs/schema/lifecycle'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

function firstReservedDecider(actors: readonly string[]): DeciderRef | null {
  const actor = actors.find((a): a is ReservedActor =>
    (RESERVED_ACTORS as readonly string[]).includes(a),
  )
  return actor === undefined ? null : { kind: 'reserved', actor }
}

function laterOf(a: CivilDate, b: CivilDate | null): CivilDate {
  return b !== null && compareCivil(b, a) === 1 ? b : a
}

export const MOVE_PARENT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.move_parent,
  async apply(tx, ctx, params) {
    const found = await parentLinkThrough(tx, ctx.case, String(params.link))
    if (found === null) return err('no_parent')
    const planned = await transitionOnCase(tx, found.parent, String(params.transition))
    if (planned !== null) await lockParentFirst(tx, found.parent, planned)
    const row = await lockEmitTarget(tx, found.parent)
    if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
      return err('no_parent')
    }
    const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
    const transition = transitionOf(lifecycle, String(params.transition))
    if (transition === null) return err('parent_move_failed')
    if (![transition.from].flat().includes(row.state)) {
      return params.ifAvailable === true ? ok(undefined) : err('parent_move_failed')
    }
    const range = await admissibleRange(
      tx,
      found.parent,
      { now: ctx.recordedAt, signal: ctx.signal },
      rangeScopeOf(transition),
    )
    const moved = await invokeLinked(
      tx,
      {
        target: found.parent,
        child: ctx.case,
        childTransitionId: ctx.transitionId,
        link: found.link,
        transitionKey: transition.key,
        decidedBy: firstReservedDecider(transition.actors),
        effectiveOn: laterOf(ctx.effectiveOn, range.earliestOn),
        payload: {},
      },
      ctx.signal,
      ctx.recordedAt,
    )
    return moved.ok ? ok(undefined) : err('parent_move_failed')
  },
}
