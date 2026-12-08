import { AppError, ErrorIds } from '@/constants/errorIds'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import * as caseFacts from './caseFacts'
import * as clockEvents from './clockEvents'
import * as clockExtensions from './clockExtensions'
import * as clockStarts from './clockStarts'
import * as feeLines from './feeLines'
import * as fines from './fines'
import * as links from './links'
import * as otherCases from './otherCases'
import * as refunds from './refunds'
import * as ruleReach from './ruleReach'
import * as steps from './steps'
import type { AllOf, AnyOf, TransitionKeyRef } from './types'
import * as votes from './votes'

const MODULES = [
  clockExtensions,
  clockStarts,
  clockEvents,
  refunds,
  feeLines,
  fines,
  otherCases,
  caseFacts,
  ruleReach,
  votes,
  steps,
  links,
]

export const VOCABULARY_CLOCK_RULE_FIELDS = {
  ...clockExtensions.CLOCK_RULE_FIELDS,
  ...clockStarts.CLOCK_RULE_FIELDS,
  ...clockEvents.CLOCK_RULE_FIELDS,
  ...refunds.CLOCK_RULE_FIELDS,
  ...feeLines.CLOCK_RULE_FIELDS,
  ...fines.CLOCK_RULE_FIELDS,
  ...otherCases.CLOCK_RULE_FIELDS,
  ...caseFacts.CLOCK_RULE_FIELDS,
  ...ruleReach.CLOCK_RULE_FIELDS,
  ...votes.CLOCK_RULE_FIELDS,
  ...steps.CLOCK_RULE_FIELDS,
  ...links.CLOCK_RULE_FIELDS,
}
export const VOCABULARY_LENGTHS = [
  ...clockExtensions.LENGTHS,
  ...clockStarts.LENGTHS,
  ...clockEvents.LENGTHS,
  ...refunds.LENGTHS,
  ...feeLines.LENGTHS,
  ...fines.LENGTHS,
  ...otherCases.LENGTHS,
  ...caseFacts.LENGTHS,
  ...ruleReach.LENGTHS,
  ...votes.LENGTHS,
  ...steps.LENGTHS,
  ...links.LENGTHS,
] as const
export const VOCABULARY_LENGTH_UNITS = [
  ...clockExtensions.LENGTH_UNITS,
  ...clockStarts.LENGTH_UNITS,
  ...clockEvents.LENGTH_UNITS,
  ...refunds.LENGTH_UNITS,
  ...feeLines.LENGTH_UNITS,
  ...fines.LENGTH_UNITS,
  ...otherCases.LENGTH_UNITS,
  ...caseFacts.LENGTH_UNITS,
  ...ruleReach.LENGTH_UNITS,
  ...votes.LENGTH_UNITS,
  ...steps.LENGTH_UNITS,
  ...links.LENGTH_UNITS,
] as const
export const VOCABULARY_MANIFEST_FIELDS = {
  ...clockExtensions.MANIFEST_FIELDS,
  ...clockStarts.MANIFEST_FIELDS,
  ...clockEvents.MANIFEST_FIELDS,
  ...refunds.MANIFEST_FIELDS,
  ...feeLines.MANIFEST_FIELDS,
  ...fines.MANIFEST_FIELDS,
  ...otherCases.MANIFEST_FIELDS,
  ...caseFacts.MANIFEST_FIELDS,
  ...ruleReach.MANIFEST_FIELDS,
  ...votes.MANIFEST_FIELDS,
  ...steps.MANIFEST_FIELDS,
  ...links.MANIFEST_FIELDS,
}
export const VOCABULARY_TRANSITION_FIELDS = {
  ...clockExtensions.TRANSITION_FIELDS,
  ...clockStarts.TRANSITION_FIELDS,
  ...clockEvents.TRANSITION_FIELDS,
  ...refunds.TRANSITION_FIELDS,
  ...feeLines.TRANSITION_FIELDS,
  ...fines.TRANSITION_FIELDS,
  ...otherCases.TRANSITION_FIELDS,
  ...caseFacts.TRANSITION_FIELDS,
  ...ruleReach.TRANSITION_FIELDS,
  ...votes.TRANSITION_FIELDS,
  ...steps.TRANSITION_FIELDS,
  ...links.TRANSITION_FIELDS,
}
export const VOCABULARY_STATE_FIELDS = {
  ...clockExtensions.STATE_FIELDS,
  ...clockStarts.STATE_FIELDS,
  ...clockEvents.STATE_FIELDS,
  ...refunds.STATE_FIELDS,
  ...feeLines.STATE_FIELDS,
  ...fines.STATE_FIELDS,
  ...otherCases.STATE_FIELDS,
  ...caseFacts.STATE_FIELDS,
  ...ruleReach.STATE_FIELDS,
  ...votes.STATE_FIELDS,
  ...steps.STATE_FIELDS,
  ...links.STATE_FIELDS,
}
export const VOCABULARY_EVENT_FIELDS = {
  ...clockExtensions.EVENT_FIELDS,
  ...clockStarts.EVENT_FIELDS,
  ...clockEvents.EVENT_FIELDS,
  ...refunds.EVENT_FIELDS,
  ...feeLines.EVENT_FIELDS,
  ...fines.EVENT_FIELDS,
  ...otherCases.EVENT_FIELDS,
  ...caseFacts.EVENT_FIELDS,
  ...ruleReach.EVENT_FIELDS,
  ...votes.EVENT_FIELDS,
  ...steps.EVENT_FIELDS,
  ...links.EVENT_FIELDS,
}
export const VOCABULARY_HOLD_KIND_FIELDS = {
  ...clockExtensions.HOLD_KIND_FIELDS,
  ...clockStarts.HOLD_KIND_FIELDS,
  ...clockEvents.HOLD_KIND_FIELDS,
  ...refunds.HOLD_KIND_FIELDS,
  ...feeLines.HOLD_KIND_FIELDS,
  ...fines.HOLD_KIND_FIELDS,
  ...otherCases.HOLD_KIND_FIELDS,
  ...caseFacts.HOLD_KIND_FIELDS,
  ...ruleReach.HOLD_KIND_FIELDS,
  ...votes.HOLD_KIND_FIELDS,
  ...steps.HOLD_KIND_FIELDS,
  ...links.HOLD_KIND_FIELDS,
}
export const VOCABULARY_LINK_KIND_FIELDS = {
  ...clockExtensions.LINK_KIND_FIELDS,
  ...clockStarts.LINK_KIND_FIELDS,
  ...clockEvents.LINK_KIND_FIELDS,
  ...refunds.LINK_KIND_FIELDS,
  ...feeLines.LINK_KIND_FIELDS,
  ...fines.LINK_KIND_FIELDS,
  ...otherCases.LINK_KIND_FIELDS,
  ...caseFacts.LINK_KIND_FIELDS,
  ...ruleReach.LINK_KIND_FIELDS,
  ...votes.LINK_KIND_FIELDS,
  ...steps.LINK_KIND_FIELDS,
  ...links.LINK_KIND_FIELDS,
}
export const VOCABULARY_FACTS = [
  ...clockExtensions.FACTS,
  ...clockStarts.FACTS,
  ...clockEvents.FACTS,
  ...refunds.FACTS,
  ...feeLines.FACTS,
  ...fines.FACTS,
  ...otherCases.FACTS,
  ...caseFacts.FACTS,
  ...ruleReach.FACTS,
  ...votes.FACTS,
  ...steps.FACTS,
  ...links.FACTS,
] as const
export const VOCABULARY_FACT_NAMES = [
  ...clockExtensions.FACT_NAMES,
  ...clockStarts.FACT_NAMES,
  ...clockEvents.FACT_NAMES,
  ...refunds.FACT_NAMES,
  ...feeLines.FACT_NAMES,
  ...fines.FACT_NAMES,
  ...otherCases.FACT_NAMES,
  ...caseFacts.FACT_NAMES,
  ...ruleReach.FACT_NAMES,
  ...votes.FACT_NAMES,
  ...steps.FACT_NAMES,
  ...links.FACT_NAMES,
] as const

export type VocabularyFact = AnyOf<
  [
    clockExtensions.Fact,
    clockStarts.Fact,
    clockEvents.Fact,
    refunds.Fact,
    feeLines.Fact,
    fines.Fact,
    otherCases.Fact,
    caseFacts.Fact,
    ruleReach.Fact,
    votes.Fact,
    steps.Fact,
    links.Fact,
  ]
>

export type VocabularyManifest = clockExtensions.Manifest &
  clockStarts.Manifest &
  clockEvents.Manifest &
  refunds.Manifest &
  feeLines.Manifest &
  fines.Manifest &
  otherCases.Manifest &
  caseFacts.Manifest &
  ruleReach.Manifest &
  votes.Manifest &
  steps.Manifest &
  links.Manifest

export function vocabularyIssues(m: PackManifestData): string[] {
  return MODULES.flatMap((mod) => mod.issues(m))
}

export function vocabularyTransitionKeyRefs(
  lifecycle: Lifecycle,
  m: PackManifestData,
): TransitionKeyRef[] {
  return MODULES.flatMap((mod) => mod.transitionKeyRefs(lifecycle, m))
}

export function vocabularyEmittedEvents(m: PackManifestData): string[] {
  return MODULES.flatMap((mod) => mod.emittedEvents(m))
}

export function vocabularyUsedEvents(m: PackManifestData): string[] {
  return MODULES.flatMap((mod) => mod.usedEvents(m))
}

export function vocabularyFactText(cond: FactCondition): string | undefined {
  for (const mod of MODULES) {
    const text = mod.factText(cond)
    if (text !== undefined) return text
  }
  return undefined
}

export function vocabularyLengthText(length: ClockLength): string | undefined {
  for (const mod of MODULES) {
    const text = mod.lengthText(length)
    if (text !== undefined) return text
  }
  return undefined
}

export function isVocabularyFact(cond: FactCondition): cond is VocabularyFact {
  return (VOCABULARY_FACT_NAMES as readonly string[]).includes(cond.fact)
}

export function vocabularyFactTextOf(cond: FactCondition): string {
  const text = vocabularyFactText(cond)
  if (text === undefined) {
    throw new AppError(ErrorIds.PACK_INVALID, 'No vocabulary module describes this fact', {
      fact: cond.fact,
    })
  }
  return text
}
