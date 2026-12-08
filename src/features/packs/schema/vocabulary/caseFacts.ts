import { z } from 'zod'
import {
  DECISION_CLASSES,
  DECISION_OF,
  type DecisionClassCondition,
  decisionClassText,
} from '@/features/lifecycle/vocabulary/caseFacts/decisionClasses'
import {
  CONSENT_QUANTIFIERS,
  type OwnerConsentCondition,
  ownerConsentText,
} from '@/features/lifecycle/vocabulary/caseFacts/ownerConsentFact'
import {
  type ParticipatedCondition,
  participatedText,
} from '@/features/lifecycle/vocabulary/caseFacts/participatedFact'
import {
  type TownFactCondition,
  townFactIssues,
  townFactText,
} from '@/features/lifecycle/vocabulary/caseFacts/townFactIssues'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import type { TransitionKeyRef } from './types'

export const CLOCK_RULE_FIELDS = {}
export const LENGTHS = [] as const
export const LENGTH_UNITS = [] as const
export const MANIFEST_FIELDS = {}
export type Manifest = Record<never, never>
export const TRANSITION_FIELDS = { decisionClass: z.enum(DECISION_CLASSES).optional() }
export const STATE_FIELDS = {}
export const EVENT_FIELDS = {}
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {}
const TownFactConditionSchema = z.strictObject({
  fact: z.literal('townFact'),
  key: z.string().min(1),
  in: z.array(z.string().min(1)).min(1),
})

const DecisionClassConditionSchema = z.strictObject({
  fact: z.literal('decisionClass'),
  of: z.enum(DECISION_OF),
  in: z.array(z.enum(DECISION_CLASSES)).min(1),
})

const ParticipatedConditionSchema = z.strictObject({
  fact: z.literal('participated'),
  who: z.literal('appellant'),
  in: z.literal('parent'),
})

const OwnerConsentConditionSchema = z.strictObject({
  fact: z.literal('ownerConsent'),
  quantifier: z.enum(CONSENT_QUANTIFIERS),
})

export const FACTS = [
  TownFactConditionSchema,
  DecisionClassConditionSchema,
  ParticipatedConditionSchema,
  OwnerConsentConditionSchema,
] as const
export type Fact =
  | TownFactCondition
  | DecisionClassCondition
  | ParticipatedCondition
  | OwnerConsentCondition
export const FACT_NAMES = ['townFact', 'decisionClass', 'participated', 'ownerConsent'] as const

export function issues(m: PackManifestData): string[] {
  return townFactIssues(m)
}

export function transitionKeyRefs(_lifecycle: Lifecycle, _m: PackManifestData): TransitionKeyRef[] {
  return []
}

export function emittedEvents(_m: PackManifestData): string[] {
  return []
}

export function usedEvents(_m: PackManifestData): string[] {
  return []
}

export function factText(cond: FactCondition): string | undefined {
  if (cond.fact === 'townFact') return townFactText(cond)
  if (cond.fact === 'decisionClass') return decisionClassText(cond)
  if (cond.fact === 'participated') return participatedText(cond)
  if (cond.fact === 'ownerConsent') return ownerConsentText(cond)
  return undefined
}

export function lengthText(_length: ClockLength): string | undefined {
  return undefined
}
