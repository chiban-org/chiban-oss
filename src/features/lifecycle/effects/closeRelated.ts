import { linksOf } from '@/features/lifecycle/links/caseLinks'
import { invokeLinked } from '@/features/lifecycle/links/childMoves'
import { err, ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

export const CLOSE_RELATED: EffectDef = {
  paramsSchema: EFFECT_PARAMS.close_related,
  async apply(tx, ctx, params) {
    const incoming = params.direction === 'incoming'
    const links = (await linksOf(tx, ctx.case)).filter(
      (l) =>
        l.linkKind === params.link &&
        l.endedOn === null &&
        (incoming
          ? l.toKind === ctx.case.kind && l.toId === ctx.case.id
          : l.fromKind === ctx.case.kind && l.fromId === ctx.case.id),
    )
    for (const link of links) {
      const target = incoming
        ? { kind: link.fromKind, id: link.fromId }
        : { kind: link.toKind, id: link.toId }
      const closed = await invokeLinked(
        tx,
        {
          target,
          child: ctx.case,
          childTransitionId: ctx.transitionId,
          link,
          transitionKey: params.transition as string,
          decidedBy: null,
          effectiveOn: ctx.effectiveOn,
          payload: {},
        },
        ctx.signal,
        ctx.recordedAt,
      )
      if (!closed.ok) return err('parent_move_failed')
    }
    return ok(undefined)
  },
}
