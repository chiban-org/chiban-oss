import { describe, expect, it } from 'vitest'
import { holdKindOf, pausedRuleKeys } from '@/features/lifecycle/holds/holdKindRules'
import { ME_PACK } from './index'

describe('the Maine development hold', () => {
  it('pauses exactly the exercise rules', () => {
    const manifest = ME_PACK.manifest
    const paused = pausedRuleKeys(manifest, holdKindOf(manifest, 'me.development_hold'))
    const exercise = manifest.rules
      .filter((r) => r.kind === 'clock' && r.clockType === 'exercise_by')
      .map((r) => r.key)
    expect([...paused].sort()).toEqual([...new Set(exercise)].sort())
  })

  it('is the pack enforcement suspension', () => {
    expect(ME_PACK.manifest.roles.holds).toEqual({
      appealSuspension: null,
      enforcementSuspension: 'me.development_hold',
    })
  })
})
