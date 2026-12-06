import { describe, expect, it } from 'vitest'
import { START_EVENT_LABELS } from '@/features/clocks/explainClock'
import { ClockRuleSchema, PackManifestSchema } from '@/features/packs/schema'
import {
  EventKeySchema,
  isLegacyEngineEvent,
  LEGACY_ENGINE_EVENTS,
} from '@/features/packs/schema/startEvents'
import { XX_EVENT_RULES } from '@/test/packs/xx/eventRules'
import { XX_PACK } from '@/test/packs/xx/index'
import { XX_INSPECTION_RECORDED_RULES } from '@/test/packs/xx/inspectionRecordedRules'
import { XX_RULES } from '@/test/packs/xx/rules'

const XX_BP_DECISION = XX_RULES[0]

describe('event keys', () => {
  it('keeps the legacy engine events in their old order', () => {
    expect(LEGACY_ENGINE_EVENTS).toHaveLength(23)
    expect(LEGACY_ENGINE_EVENTS[0]).toBe('regional_impact_notice_mailed')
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
    expect(isLegacyEngineEvent('application_received')).toBe(false)
    expect(isLegacyEngineEvent('xx.review_opened')).toBe(false)
  })

  it('lets a rule start on, and be met by, an application event', () => {
    const parsed = PackManifestSchema.safeParse(XX_EVENT_RULES.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })

  it('lets a rule be met by any recorded inspection result', () => {
    const parsed = PackManifestSchema.safeParse(XX_INSPECTION_RECORDED_RULES.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })

  it('lets a lifecycle transition emit an application event', () => {
    const emitted = (XX_PACK.manifest.lifecycles ?? []).flatMap((l) =>
      l.transitions.flatMap((t) => t.emits ?? []),
    )
    expect(emitted).toContain('incomplete_notice_sent')
    const parsed = PackManifestSchema.safeParse(XX_PACK.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })

  it('keeps every legacy label', () => expect(Object.keys(START_EVENT_LABELS)).toHaveLength(27))
})
