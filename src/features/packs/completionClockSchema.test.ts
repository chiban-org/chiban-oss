import { ME_PACK } from '@packs/me'
import { describe, expect, it } from 'vitest'
import { type ClockRule, PackManifestSchema } from '@/features/packs/schema'

const KEY = 'me.ssw.completeness'
const COMPLETION_EVENT = 'application_completed'

function clockOf(key: string): ClockRule | undefined {
  return ME_PACK.manifest.rules.find((r): r is ClockRule => r.kind === 'clock' && r.key === key)
}

function metByCompletion(rule: ClockRule | undefined): boolean {
  if (rule === undefined) return false
  const satisfiers = rule.satisfiedBy
  const keys = satisfiers === undefined || Array.isArray(satisfiers) ? satisfiers : satisfiers.allOf
  return keys?.includes(COMPLETION_EVENT) ?? false
}

function withCompletenessRule(change: Partial<ClockRule>) {
  const rules = ME_PACK.manifest.rules.map((r) =>
    r.key === KEY && r.kind === 'clock' ? { ...r, ...change } : r,
  )
  const parsed = PackManifestSchema.safeParse({ ...ME_PACK.manifest, rules })
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

describe('clocks met when staff mark the application complete', () => {
  it('the Maine wastewater completeness date is one', () => {
    expect(metByCompletion(clockOf(KEY))).toBe(true)
  })

  it('starts at receipt', () => {
    expect(clockOf(KEY)?.startEvent).toBe('application_received')
  })

  it('refuses one met on completion that does not start at receipt', () => {
    expect(withCompletenessRule({ startEvent: 'permit_issued' })).toContain(
      `clock ${KEY} is met by ${COMPLETION_EVENT} and must start at application_received or received`,
    )
  })
})
