import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import type { ClockRule } from '@/features/packs/schema'

const SATISFIER_FLAGS = ['satisfiedByDecision', 'satisfiedByInspection', 'satisfiedByCompletion']

const EXPECTED_SATISFIERS: Record<string, readonly string[]> = {
  'nh.bp.decision': ['decided', 'issued'],
  'nh.pb.decision': ['decided', 'issued'],
  'nh.zba.decision': ['decided', 'issued'],
}

const clocks = NH_PACK.manifest.rules.filter((r): r is ClockRule => r.kind === 'clock')

describe('nh satisfiers', () => {
  it('uses no satisfier flag', () =>
    expect(clocks.filter((r) => SATISFIER_FLAGS.some((f) => f in r)).map((r) => r.key)).toEqual([]))

  it('meets each converted clock by the events the old flag stood for', () =>
    expect(
      Object.fromEntries(
        Object.keys(EXPECTED_SATISFIERS).map((k) => [
          k,
          clocks.find((r) => r.key === k)?.satisfiedBy,
        ]),
      ),
    ).toEqual(EXPECTED_SATISFIERS))

  it('declares the planning board decision clock as a lifecycle outcome', () =>
    expect(clocks.find((r) => r.key === 'nh.pb.decision')?.consequence.kind).toBe(
      'lifecycle_outcome',
    ))
})
