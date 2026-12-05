import { describe, expect, it } from 'vitest'
import { ClockRuleSchema } from '@/features/packs/schema'
import {
  EventKeySchema,
  isLegacyEngineEvent,
  LEGACY_ENGINE_EVENTS,
} from '@/features/packs/schema/startEvents'
import { XX_RULES } from '@/test/packs/xx/rules'

const XX_BP_DECISION = XX_RULES[0]

describe('event keys', () => {
  it('keeps the legacy engine events in their old order', () => {
    expect(LEGACY_ENGINE_EVENTS).toHaveLength(27)
    expect(LEGACY_ENGINE_EVENTS[0]).toBe('application_received')
    expect(LEGACY_ENGINE_EVENTS.at(-1)).toBe('review_hearing_scheduled')
  })

  it('accepts reserved, legacy and pack event keys', () => {
    for (const key of [
      'decided',
      'application_received',
      'xx.review_opened',
      'ky.recommendation_made',
    ])
      expect(EventKeySchema.safeParse(key).success).toBe(true)
  })

  it('refuses malformed event keys', () => {
    for (const key of ['', 'Decided', 'xx.', '.xx', 'xx review'])
      expect(EventKeySchema.safeParse(key).success).toBe(false)
  })

  it('lets a clock start on a pack event', () =>
    expect(
      ClockRuleSchema.safeParse({ ...XX_BP_DECISION, startEvent: 'xx.review_opened' }).success,
    ).toBe(true))

  it('tells legacy events apart', () => {
    expect(isLegacyEngineEvent('hearing_held')).toBe(true)
    expect(isLegacyEngineEvent('xx.review_opened')).toBe(false)
  })
})
