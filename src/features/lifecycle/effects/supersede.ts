import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm'
import { appealNodes, caseLinks, caseTransitions, recordEvents } from '@/db/schema'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { err, ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import { metLapsedClock, supersedeMoveClocks } from './supersedeClocks'
import type { EffectDef } from './types'

export const SUPERSEDE: EffectDef = {
  paramsSchema: EFFECT_PARAMS.supersede,
  async apply(tx, ctx, params) {
    const keys = params.transitions as string[]
    const [target] = await tx
      .select()
      .from(caseTransitions)
      .where(
        and(
          eq(caseTransitions.caseKind, ctx.case.kind),
          eq(caseTransitions.caseId, ctx.case.id),
          inArray(caseTransitions.transitionKey, keys),
          isNull(caseTransitions.supersededBy),
        ),
      )
      .orderBy(desc(caseTransitions.seq))
      .limit(1)
    if (target === undefined) return err('no_target')
    const [open] = await tx
      .select({ id: caseLinks.id })
      .from(caseLinks)
      .where(
        and(
          eq(caseLinks.targetTransitionId, target.id),
          isNull(caseLinks.endedOn),
          ctx.viaLinkId === undefined ? undefined : ne(caseLinks.id, ctx.viaLinkId),
        ),
      )
      .limit(1)
    if (open !== undefined) return err('open_challenge')
    await tx
      .update(caseTransitions)
      .set({ supersededBy: ctx.transitionId, supersededAt: ctx.recordedAt })
      .where(eq(caseTransitions.id, target.id))
    await tx
      .update(appealNodes)
      .set({ supersededAt: ctx.recordedAt })
      .where(eq(appealNodes.caseTransitionId, target.id))
    await supersedeMoveClocks(tx, ctx.case, target.id)
    await tx
      .delete(recordEvents)
      .where(
        and(
          eq(recordEvents.applicationId, ctx.case.id),
          eq(recordEvents.kind, 'appeal_period_expired'),
          eq(recordEvents.recordedByKind, 'system'),
        ),
      )
    const decider = target.decidedBy as { kind: string; actor?: string }
    const clock = (target.payload as { clock?: string }).clock
    if (decider.actor === 'operation_of_law' && clock !== undefined) {
      await metLapsedClock(tx, ctx.case, clock, ctx.effectiveOn)
    }
    await writeAudit(
      tx,
      {
        actor: toAuditActor(ctx.recordedBy),
        action: 'case.move_superseded',
        entityType: 'application',
        entityId: ctx.case.id,
        after: { supersededMoveId: target.id, byMoveId: ctx.transitionId },
      },
      ctx.signal,
    )
    return ok(undefined)
  },
}
