import { describe, expect, it } from 'vitest'
import type { Tx } from '@/db/client'
import { EFFECT_PARAMS } from '@/features/lifecycle/effects/params'
import { EFFECTS } from '@/features/lifecycle/effects/registry'
import type { EffectContext } from '@/features/lifecycle/effects/types'

describe('phase 4 seams', () => {
  it('registers every phase 4 effect', () =>
    expect(Object.keys(EFFECTS)).toEqual(
      expect.arrayContaining(['cancel_open_inspections', 'bind_slot', 'set_parcel_area']),
    ))

  it('accepts the appeal node kinds on add_decision_node', () =>
    expect(
      EFFECT_PARAMS.add_decision_node.safeParse({
        type: 'add_decision_node',
        kind: 'rehearing_outcome',
      }).success,
    ).toBe(true))

  it('cancels nothing on a case that is not an application', async () => {
    const ctx = { case: { kind: 'appeal', id: 'a1' }, signal: new AbortController().signal }
    const applied = await EFFECTS.cancel_open_inspections.apply({} as Tx, ctx as EffectContext, {
      type: 'cancel_open_inspections',
      reason: 'permit_suspended',
    })
    expect(applied.ok).toBe(true)
  })
})
