import { z } from 'zod'
import { restartEvents, restartIssues } from '@/features/lifecycle/clocks/restartRule'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import { EventKeySchema } from '../startEvents'
import type { TransitionKeyRef } from './types'

export const CLOCK_RULE_FIELDS = {
  restartOn: z.array(EventKeySchema).min(1).optional(),
}
export const LENGTHS = [] as const
export const LENGTH_UNITS = [] as const
export const MANIFEST_FIELDS = {}
export type Manifest = Record<never, never>
export const TRANSITION_FIELDS = {}
export const STATE_FIELDS = {}
export const EVENT_FIELDS = {}
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {}
export const FACTS = [] as const
export type Fact = never
export const FACT_NAMES = [] as const

export function issues(m: PackManifestData): string[] {
  return restartIssues(m)
}

export function transitionKeyRefs(_lifecycle: Lifecycle, _m: PackManifestData): TransitionKeyRef[] {
  return []
}

export function emittedEvents(_m: PackManifestData): string[] {
  return []
}

export function usedEvents(m: PackManifestData): string[] {
  return restartEvents(m)
}

export function factText(_cond: FactCondition): string | undefined {
  return undefined
}

export function lengthText(_length: ClockLength): string | undefined {
  return undefined
}
