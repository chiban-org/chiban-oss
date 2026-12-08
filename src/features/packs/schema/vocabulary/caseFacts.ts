import { z } from 'zod'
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
export const TRANSITION_FIELDS = {}
export const STATE_FIELDS = {}
export const EVENT_FIELDS = {}
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {}
const TownFactConditionSchema = z.strictObject({
  fact: z.literal('townFact'),
  key: z.string().min(1),
  in: z.array(z.string().min(1)).min(1),
})

export const FACTS = [TownFactConditionSchema] as const
export type Fact = TownFactCondition
export const FACT_NAMES = ['townFact'] as const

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
  return undefined
}

export function lengthText(_length: ClockLength): string | undefined {
  return undefined
}
