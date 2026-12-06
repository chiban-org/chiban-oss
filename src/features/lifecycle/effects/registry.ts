import { ADJUST_CLOCK } from './adjustClockEffect'
import { ADD_DECISION_NODE } from './decisionNode'
import { EMIT_ON_PARENT } from './emitOnParent'
import { PLACE_HOLD, RELEASE_HOLD } from './holdEffects'
import type { EffectKey } from './params'
import { REVERSE_FEES } from './reverseFees'
import { START_FOLLOW_UP } from './startFollowUp'
import { SUPERSEDE } from './supersede'
import type { EffectDef } from './types'

export const EFFECTS: Record<EffectKey, EffectDef> = {
  start_follow_up: START_FOLLOW_UP,
  adjust_clock: ADJUST_CLOCK,
  emit_on_parent: EMIT_ON_PARENT,
  place_hold: PLACE_HOLD,
  release_hold: RELEASE_HOLD,
  add_decision_node: ADD_DECISION_NODE,
  reverse_fees: REVERSE_FEES,
  supersede: SUPERSEDE,
}
