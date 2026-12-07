import {
  type AppealDecisionNodeParams,
  writeAppealDecisionNode,
} from '@/features/appeals/appealDecisionNode'
import { addOutcomeNodeTx } from '@/features/applications/outcomeNodes'
import { DECISION_OUTCOMES } from '@/features/packs/schema/factConditions'
import { ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

export const ADD_DECISION_NODE: EffectDef = {
  paramsSchema: EFFECT_PARAMS.add_decision_node,
  async apply(tx, ctx, params) {
    if (ctx.case.kind === 'appeal') {
      await writeAppealDecisionNode(tx, ctx, params as unknown as AppealDecisionNodeParams)
      return ok(undefined)
    }
    const outcome = DECISION_OUTCOMES.find((o) => o === ctx.outcome)
    await addOutcomeNodeTx(
      tx,
      {
        kind: params.kind as
          | 'legislative_decision'
          | 'planning_decision'
          | 'administrative_decision',
        applicationId: ctx.case.id,
        occurredOn: ctx.effectiveOn,
        ...(outcome === undefined ? {} : { outcome }),
        createdBy: ctx.recordedBy.kind === 'system' ? null : ctx.recordedBy.userId,
        caseTransitionId: ctx.transitionId,
      },
      ctx.signal,
    )
    return ok(undefined)
  },
}
