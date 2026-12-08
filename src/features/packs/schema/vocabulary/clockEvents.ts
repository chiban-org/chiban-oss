import { z } from 'zod'
import {
  derivedEventKeys,
  derivedIssues,
  derivedTermEvents,
} from '@/features/lifecycle/clocks/derivedIssues'
import { boundEvents, boundIssues } from '@/features/lifecycle/clocks/linkedBoundRule'
import { restartEvents, restartIssues } from '@/features/lifecycle/clocks/restartRule'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import { EventKeySchema } from '../startEvents'
import type { TransitionKeyRef } from './types'

const OffsetSchema = z.strictObject({
  unit: z.enum(['days', 'business_days']),
  value: z.number().int().min(1).max(365),
})

const DerivedTermSchema = z.union([
  z.strictObject({ event: EventKeySchema, offset: OffsetSchema.optional() }),
  z.strictObject({
    nextRegularMeeting: z.strictObject({ boardKind: z.string().min(1), after: EventKeySchema }),
  }),
])
export type DerivedTerm = z.infer<typeof DerivedTermSchema>

export const DerivedEventSchema = z.union([
  z.strictObject({ earliestOf: z.array(DerivedTermSchema).min(2) }),
  z.strictObject({ latestOf: z.array(DerivedTermSchema).min(2) }),
])
export type DerivedEvent = z.infer<typeof DerivedEventSchema>

const LinkedBoundSchema = z.strictObject({
  link: z.string().min(1),
  event: EventKeySchema.optional(),
  clock: z.string().min(1).optional(),
  plusDays: z.number().int().min(0).max(365),
})

export const CLOCK_RULE_FIELDS = {
  restartOn: z.array(EventKeySchema).min(1).optional(),
  bounds: z
    .strictObject({ floor: LinkedBoundSchema.optional(), ceiling: LinkedBoundSchema.optional() })
    .optional(),
}
export const LENGTHS = [] as const
export const LENGTH_UNITS = [] as const
export const MANIFEST_FIELDS = {}
export type Manifest = Record<never, never>
export const TRANSITION_FIELDS = {}
export const STATE_FIELDS = {}
export const EVENT_FIELDS = { derived: DerivedEventSchema.optional() }
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {}
export const FACTS = [] as const
export type Fact = never
export const FACT_NAMES = [] as const

export function issues(m: PackManifestData): string[] {
  return [...restartIssues(m), ...derivedIssues(m), ...boundIssues(m)]
}

export function transitionKeyRefs(_lifecycle: Lifecycle, _m: PackManifestData): TransitionKeyRef[] {
  return []
}

export function emittedEvents(m: PackManifestData): string[] {
  return derivedEventKeys(m)
}

export function usedEvents(m: PackManifestData): string[] {
  return [...restartEvents(m), ...derivedTermEvents(m), ...boundEvents(m)]
}

export function factText(_cond: FactCondition): string | undefined {
  return undefined
}

export function lengthText(_length: ClockLength): string | undefined {
  return undefined
}
