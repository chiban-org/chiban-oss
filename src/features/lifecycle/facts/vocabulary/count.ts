import { z } from 'zod'
import { EventKeySchema } from '@/features/packs/schema/startEvents'

export interface CountBounds {
  gte?: number
  lte?: number
}

export type CountOf = { event: string } | { stepType: string }
export type CountScope = 'case' | 'case_and_links'

export interface CountFact extends CountBounds {
  fact: 'count'
  of: CountOf
  scope: CountScope
  links?: string[]
}

const boundSchema = z.number().int().min(0).optional()
export const BOUND_FIELDS = { gte: boundSchema, lte: boundSchema }

export function hasBound(bounds: CountBounds): boolean {
  return bounds.gte !== undefined || bounds.lte !== undefined
}

export const NO_BOUND = { message: 'a count needs gte or lte' }

export const CountFactSchema = z
  .strictObject({
    fact: z.literal('count'),
    of: z.union([
      z.strictObject({ event: EventKeySchema }),
      z.strictObject({ stepType: z.string().min(1) }),
    ]),
    scope: z.enum(['case', 'case_and_links']),
    links: z.array(z.string().min(1)).min(1).optional(),
    ...BOUND_FIELDS,
  })
  .refine(hasBound, NO_BOUND)
  .refine((c) => c.links === undefined || c.scope === 'case_and_links', {
    message: 'a count names links only with scope case_and_links',
  })

export function withinBounds(n: number, bounds: CountBounds): boolean {
  if (bounds.gte !== undefined && n < bounds.gte) return false
  return bounds.lte === undefined || n <= bounds.lte
}

export function boundsText(bounds: CountBounds): string {
  if (bounds.gte !== undefined && bounds.lte !== undefined) {
    return bounds.gte === bounds.lte
      ? `exactly ${bounds.gte}`
      : `between ${bounds.gte} and ${bounds.lte}`
  }
  if (bounds.gte !== undefined) return `at least ${bounds.gte}`
  return bounds.lte === 0 || bounds.lte === undefined ? 'no' : `no more than ${bounds.lte}`
}

function countedText(of: CountOf): string {
  return 'event' in of ? `${of.event} events` : `${of.stepType.replaceAll('_', ' ')} moves`
}

function scopeText(fact: CountFact): string {
  if (fact.scope === 'case') return 'on the case'
  if (fact.links === undefined) return 'on the case and its linked cases'
  return `on the case and the cases it is linked to by ${fact.links.join(' or ')}`
}

export function countText(fact: CountFact): string {
  return `${boundsText(fact)} ${countedText(fact.of)} ${scopeText(fact)}`
}

export function stepTypeOf(fact: CountFact): string | null {
  return 'stepType' in fact.of ? fact.of.stepType : null
}

export function eventOf(fact: CountFact): string | null {
  return 'event' in fact.of ? fact.of.event : null
}
