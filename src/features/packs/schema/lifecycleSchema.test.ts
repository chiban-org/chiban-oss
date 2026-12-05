import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import {
  LifecycleSchema,
  LifecycleStateSchema,
  LifecycleTransitionSchema,
  OperationOfLawSpecSchema,
  PackManifestSchema,
} from '@/features/packs/schema'

const state = { key: 'lodged', label: 'Lodged', category: 'intake' }
const move = {
  key: 'take_up',
  label: 'Take up',
  from: 'lodged',
  to: 'before_land_board',
  action: { type: 'staff_action' },
  actors: ['official'],
}

describe('lifecycle schema', () => {
  it('parses a lifecycle and keeps action params', () => {
    const parsed = LifecycleSchema.parse({
      key: 'xx.review_process',
      version: 1,
      caseKind: 'application',
      initial: 'lodged',
      states: [state],
      transitions: [{ ...move, action: { type: 'body_vote', outcomes: ['grant'] } }],
    })
    expect(parsed.transitions[0]?.action).toEqual({ type: 'body_vote', outcomes: ['grant'] })
  })

  it('keeps outcome-keyed events', () =>
    expect(
      LifecycleTransitionSchema.parse({ ...move, outcomeEmits: { grant: ['xx.granted'] } })
        .outcomeEmits,
    ).toEqual({ grant: ['xx.granted'] }))

  it('accepts an outcome map and a record-only move', () => {
    expect(
      LifecycleTransitionSchema.safeParse({ ...move, to: { grant: 'land_board_granted' } }).success,
    ).toBe(true)
    expect(LifecycleTransitionSchema.safeParse({ ...move, to: undefined }).success).toBe(true)
  })

  it('refuses an unknown step type, category or case kind', () => {
    expect(
      LifecycleTransitionSchema.safeParse({ ...move, action: { type: 'dance' } }).success,
    ).toBe(false)
    expect(LifecycleStateSchema.safeParse({ ...state, category: 'pending' }).success).toBe(false)
    expect(
      LifecycleSchema.safeParse({
        key: 'xx.r',
        version: 1,
        caseKind: 'permit',
        initial: 'lodged',
        states: [state],
        transitions: [move],
      }).success,
    ).toBe(false)
  })

  it('accepts each effective date source including clock_start', () => {
    for (const effectiveOn of [
      'original_due',
      'adjusted_due',
      'fired_on',
      'request_on',
      'clock_start',
    ])
      expect(
        OperationOfLawSpecSchema.safeParse({
          clock: 'xx.sr.decision',
          trigger: 'on_elapse',
          effectiveOn,
        }).success,
      ).toBe(true)
  })

  it('keeps every real pack valid with no lifecycle fields', () => {
    for (const id of ['nh', 'me', 'ky'])
      expect(PackManifestSchema.safeParse(packById(id).manifest).success).toBe(true)
  })
})
