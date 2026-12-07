import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import { holdKindOf, pausedRuleKeys } from '@/features/lifecycle/holds/holdKindRules'

const manifest = NH_PACK.manifest

describe('the NH exercise clock group', () => {
  it('groups exactly the exercise rules', () =>
    expect(
      [...pausedRuleKeys(manifest, holdKindOf(manifest, 'nh.appeal_suspension'))].sort(),
    ).toEqual(
      manifest.rules
        .filter((r) => r.kind === 'clock' && r.clockType === 'exercise_by')
        .map((r) => r.key)
        .sort(),
    ))

  it('is the hold kind the pack suspends an appealed permit by', () =>
    expect(manifest.roles.holds.appealSuspension).toBe('nh.appeal_suspension'))
})
