import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { stepOutcomes } from '@/features/lifecycle/steps/params'
import type { PackManifest } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'

vi.mock('@/features/lifecycle/vocabulary/steps/keys', () => ({
  STEP_KEYS: ['probe_step'],
  STEP_PARAMS: { probe_step: z.strictObject({ type: z.literal('probe_step') }) },
  STEP_PAYLOAD_KEYS: { probe_step: ['filed_on', 'outcome'] },
  STEP_OUTCOMES: { probe_step: () => ['valid', 'insufficient'] },
  EFFECT_KEYS: ['probe_effect'],
  EFFECT_PARAMS: { probe_effect: z.strictObject({ type: z.literal('probe_effect') }) },
}))

function withProbeMoves(): PackManifest {
  const m = XX_LIFECYCLE.manifest
  return {
    ...m,
    events: [...(m.events ?? []), { key: 'xx.protest_valid', label: 'Protest valid' }],
    lifecycles: (m.lifecycles ?? []).map((l, i) =>
      i === 0
        ? {
            ...l,
            transitions: [
              ...l.transitions,
              {
                key: 'probe_protest',
                label: 'Record the protest',
                from: l.initial,
                to: { valid: l.initial, insufficient: null },
                action: { type: 'probe_step' as never },
                actors: ['official'],
                outcomeEmits: { valid: ['xx.protest_valid'] },
                effects: [{ type: 'probe_effect' as never }],
                when: { fact: 'event', event: 'xx.protest_valid', occurred: false },
              },
            ],
          }
        : l,
    ),
  }
}

describe('a vocabulary step and effect in a pack', () => {
  it('returns the outcomes the module declares for its step', () =>
    expect(stepOutcomes({ type: 'probe_step' as never })).toEqual(['valid', 'insufficient']))

  it('validates a move with the step, an outcome map and the effect', () =>
    expect(issuesOf(withProbeMoves())).toEqual([]))
})
