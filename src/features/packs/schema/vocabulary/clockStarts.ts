import { z } from 'zod'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle } from '../lifecycle'
import { LocalOptionConditionSchema } from '../localOptions'
import type { PackManifestData } from '../manifest'
import {
  clockStartIssues,
  clockStartKeyRefs,
  listRuleStartEvents,
  startLengthText,
} from './clockStartsIssues'
import type { TransitionKeyRef } from './types'

const count = z.number().int().positive()
const offsetDays = z.number().int().min(0)

export const CLOCK_RULE_FIELDS = {
  startFrom: z.object({ field: z.string().min(1) }).optional(),
  bars: z.array(z.string().min(1)).min(1).optional(),
  startAt: z.object({ dateField: z.string().min(1), timeField: z.string().min(1) }).optional(),
  cutoff: z.object({ minute: z.number().int().min(0).max(1439) }).optional(),
  deliveryOffset: z
    .object({
      field: z.string().min(1),
      unit: z.enum(['days', 'business_days']),
      days: z.object({
        mail: offsetDays.optional(),
        hand: offsetDays.optional(),
        email: offsetDays.optional(),
        posting: offsetDays.optional(),
      }),
    })
    .optional(),
}
export const LENGTHS = [
  z.object({
    unit: z.literal('from_payload'),
    transition: z.string().min(1),
    field: z.string().min(1),
    ceiling: z.object({ unit: z.enum(['days', 'business_days', 'months']), value: count }),
  }),
  z.object({ unit: z.literal('hours'), value: count }),
  z.object({
    unit: z.literal('days_or_business_days'),
    value: count,
    businessDaysWhen: LocalOptionConditionSchema,
  }),
] as const
export const LENGTH_UNITS = ['from_payload', 'hours', 'days_or_business_days'] as const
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
  return clockStartIssues(m)
}

export function transitionKeyRefs(lifecycle: Lifecycle, m: PackManifestData): TransitionKeyRef[] {
  return clockStartKeyRefs(lifecycle, m)
}

export function emittedEvents(m: PackManifestData): string[] {
  return listRuleStartEvents(m)
}

export function usedEvents(_m: PackManifestData): string[] {
  return []
}

export function factText(_cond: FactCondition): string | undefined {
  return undefined
}

export function lengthText(length: ClockLength): string | undefined {
  return startLengthText(length)
}
