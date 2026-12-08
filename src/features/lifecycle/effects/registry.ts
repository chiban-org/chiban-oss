import { vocabularyEffects, withVocabulary } from '@/features/lifecycle/vocabulary'
import { VOCABULARY_EFFECT_KEYS } from '@/features/lifecycle/vocabulary/keys'
import { ADJUST_CLOCK } from './adjustClockEffect'
import { BIND_SLOT } from './bindSlot'
import { CANCEL_OPEN_INSPECTIONS } from './cancelInspections'
import { CLOSE_RELATED } from './closeRelated'
import { ADD_DECISION_NODE } from './decisionNode'
import { EMIT_ON_PARENT } from './emitOnParent'
import { PLACE_HOLD, RELEASE_HOLD } from './holdEffects'
import { MOVE_PARENT } from './moveParent'
import type { EffectKey } from './params'
import {
  REMAND_PARENT,
  RESUME_PARENT,
  REVERSE_PARENT,
  SUPERSEDE_PARENT,
  SUSPEND_PARENT,
} from './parentEffects'
import { RESTORE_REVIEW_PERIOD } from './restoreReviewPeriod'
import { RESUBMISSION_BAR } from './resubmissionBar'
import { REVERSE_FEES } from './reverseFees'
import { SET_PARCEL_AREA } from './setParcelArea'
import { START_FOLLOW_UP } from './startFollowUp'
import { SUPERSEDE } from './supersede'
import type { EffectDef } from './types'

const CORE_EFFECTS = {
  start_follow_up: START_FOLLOW_UP,
  adjust_clock: ADJUST_CLOCK,
  emit_on_parent: EMIT_ON_PARENT,
  place_hold: PLACE_HOLD,
  release_hold: RELEASE_HOLD,
  add_decision_node: ADD_DECISION_NODE,
  reverse_fees: REVERSE_FEES,
  supersede: SUPERSEDE,
  suspend_parent: SUSPEND_PARENT,
  resume_parent: RESUME_PARENT,
  reverse_parent: REVERSE_PARENT,
  remand_parent: REMAND_PARENT,
  supersede_parent: SUPERSEDE_PARENT,
  close_related: CLOSE_RELATED,
  resubmission_bar: RESUBMISSION_BAR,
  restore_review_period: RESTORE_REVIEW_PERIOD,
  cancel_open_inspections: CANCEL_OPEN_INSPECTIONS,
  bind_slot: BIND_SLOT,
  set_parcel_area: SET_PARCEL_AREA,
  move_parent: MOVE_PARENT,
}

export const EFFECTS: Record<EffectKey, EffectDef> = withVocabulary(
  CORE_EFFECTS,
  VOCABULARY_EFFECT_KEYS,
  vocabularyEffects,
)
