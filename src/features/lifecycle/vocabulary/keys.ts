import type { StepAction } from '@/features/lifecycle/steps/params'
import * as caseFacts from './caseFacts/keys'
import * as clockEvents from './clockEvents/keys'
import * as clockExtensions from './clockExtensions/keys'
import * as clockStarts from './clockStarts/keys'
import * as feeLines from './feeLines/keys'
import * as fines from './fines/keys'
import * as links from './links/keys'
import * as otherCases from './otherCases/keys'
import * as refunds from './refunds/keys'
import * as ruleReach from './ruleReach/keys'
import * as steps from './steps/keys'
import * as votes from './votes/keys'

export const VOCABULARY_STEP_KEYS = [
  ...clockExtensions.STEP_KEYS,
  ...clockStarts.STEP_KEYS,
  ...clockEvents.STEP_KEYS,
  ...refunds.STEP_KEYS,
  ...feeLines.STEP_KEYS,
  ...fines.STEP_KEYS,
  ...otherCases.STEP_KEYS,
  ...caseFacts.STEP_KEYS,
  ...ruleReach.STEP_KEYS,
  ...votes.STEP_KEYS,
  ...steps.STEP_KEYS,
  ...links.STEP_KEYS,
] as const
export type VocabularyStepKey = (typeof VOCABULARY_STEP_KEYS)[number]
export const VOCABULARY_STEP_PARAMS = {
  ...clockExtensions.STEP_PARAMS,
  ...clockStarts.STEP_PARAMS,
  ...clockEvents.STEP_PARAMS,
  ...refunds.STEP_PARAMS,
  ...feeLines.STEP_PARAMS,
  ...fines.STEP_PARAMS,
  ...otherCases.STEP_PARAMS,
  ...caseFacts.STEP_PARAMS,
  ...ruleReach.STEP_PARAMS,
  ...votes.STEP_PARAMS,
  ...steps.STEP_PARAMS,
  ...links.STEP_PARAMS,
}
export const VOCABULARY_STEP_PAYLOAD_KEYS = {
  ...clockExtensions.STEP_PAYLOAD_KEYS,
  ...clockStarts.STEP_PAYLOAD_KEYS,
  ...clockEvents.STEP_PAYLOAD_KEYS,
  ...refunds.STEP_PAYLOAD_KEYS,
  ...feeLines.STEP_PAYLOAD_KEYS,
  ...fines.STEP_PAYLOAD_KEYS,
  ...otherCases.STEP_PAYLOAD_KEYS,
  ...caseFacts.STEP_PAYLOAD_KEYS,
  ...ruleReach.STEP_PAYLOAD_KEYS,
  ...votes.STEP_PAYLOAD_KEYS,
  ...steps.STEP_PAYLOAD_KEYS,
  ...links.STEP_PAYLOAD_KEYS,
}

type StepOutcomes = (params: StepAction) => readonly string[]

export const VOCABULARY_STEP_OUTCOMES: ReadonlyMap<string, StepOutcomes> = new Map(
  [
    clockExtensions.STEP_OUTCOMES,
    clockStarts.STEP_OUTCOMES,
    clockEvents.STEP_OUTCOMES,
    refunds.STEP_OUTCOMES,
    feeLines.STEP_OUTCOMES,
    fines.STEP_OUTCOMES,
    otherCases.STEP_OUTCOMES,
    caseFacts.STEP_OUTCOMES,
    ruleReach.STEP_OUTCOMES,
    votes.STEP_OUTCOMES,
    steps.STEP_OUTCOMES,
    links.STEP_OUTCOMES,
  ].flatMap((outcomes) =>
    Object.entries(outcomes as Readonly<Record<string, StepOutcomes | undefined>>).flatMap(
      ([key, of]): [string, StepOutcomes][] => (of === undefined ? [] : [[key, of]]),
    ),
  ),
)

export const VOCABULARY_EFFECT_KEYS = [
  ...clockExtensions.EFFECT_KEYS,
  ...clockStarts.EFFECT_KEYS,
  ...clockEvents.EFFECT_KEYS,
  ...refunds.EFFECT_KEYS,
  ...feeLines.EFFECT_KEYS,
  ...fines.EFFECT_KEYS,
  ...otherCases.EFFECT_KEYS,
  ...caseFacts.EFFECT_KEYS,
  ...ruleReach.EFFECT_KEYS,
  ...votes.EFFECT_KEYS,
  ...steps.EFFECT_KEYS,
  ...links.EFFECT_KEYS,
] as const
export type VocabularyEffectKey = (typeof VOCABULARY_EFFECT_KEYS)[number]
export const VOCABULARY_EFFECT_PARAMS = {
  ...clockExtensions.EFFECT_PARAMS,
  ...clockStarts.EFFECT_PARAMS,
  ...clockEvents.EFFECT_PARAMS,
  ...refunds.EFFECT_PARAMS,
  ...feeLines.EFFECT_PARAMS,
  ...fines.EFFECT_PARAMS,
  ...otherCases.EFFECT_PARAMS,
  ...caseFacts.EFFECT_PARAMS,
  ...ruleReach.EFFECT_PARAMS,
  ...votes.EFFECT_PARAMS,
  ...steps.EFFECT_PARAMS,
  ...links.EFFECT_PARAMS,
}
