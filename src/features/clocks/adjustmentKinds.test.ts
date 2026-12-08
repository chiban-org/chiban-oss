import { describe, expect, it } from 'vitest'
import type { ClockRule } from '@/features/packs/schema'
import { XX_SR_RULES } from '@/test/packs/xx/lifecycleRules'
import { ADJUSTMENT_KINDS, adjustmentAllowed, adjustmentKindLabel } from './adjustmentKinds'

const RULE: ClockRule = { ...(XX_SR_RULES[0] as ClockRule), allowedAdjustments: ['extension'] }

describe('the version election adjustment', () => {
  it('is recorded by the engine whatever the rule lists', () => {
    expect(adjustmentAllowed(RULE, 'version_election')).toBe(true)
    expect(adjustmentAllowed(RULE, 'waiver')).toBe(false)
  })
  it('is not a kind a pack may list or staff may pick', () =>
    expect(ADJUSTMENT_KINDS).not.toContain('version_election'))
  it('has its own label', () =>
    expect(adjustmentKindLabel('version_election')).toBe('Recomputed on an election of rules'))
})
