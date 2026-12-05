import { describe, expect, it } from 'vitest'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { XX_REVIEW_PROCESS } from '@/test/packs/xx/lifecycle'
import { err, ok } from '@/types/result'
import { deciderFits, outcomeEvents, targetFor } from './moveChecks'

const get = (key: string): LifecycleTransition =>
  XX_REVIEW_PROCESS.transitions.find((t) => t.key === key)!
const decide = get('decide')
const takeUp = get('take_up')
const abandon = get('abandon')
const extendReview = get('extend_review')

describe('move checks', () => {
  it('fits deciders to actors', () => {
    expect(deciderFits(decide, { kind: 'body', boardId: 'b1' }, 'land_board', [])).toBe(true)
    expect(deciderFits(decide, { kind: 'body', boardId: 'b1' }, 'review_panel', [])).toBe(false)
    expect(deciderFits(takeUp, { kind: 'person', userId: 'u1' }, null, [])).toBe(true)
    expect(deciderFits(abandon, { kind: 'reserved', actor: 'applicant' }, null, [])).toBe(true)
    expect(deciderFits(abandon, { kind: 'person', userId: 'u1' }, null, [])).toBe(false)
  })

  it('maps outcomes to targets', () => {
    expect(targetFor(decide, 'deny')).toEqual(ok('turned_down'))
    expect(targetFor(decide, 'maybe')).toEqual(err('unmapped'))
    expect(targetFor(decide, null)).toEqual(err('unmapped'))
    expect(targetFor(extendReview, null)).toEqual(ok(null))
    expect(targetFor(takeUp, null)).toEqual(ok('before_land_board'))
    expect(targetFor({ ...decide, to: { grant: 'unmapped' } }, 'grant')).toEqual(ok('unmapped'))
  })

  it("appends only the chosen outcome's events after the plain ones", () => {
    const t = {
      ...decide,
      emits: ['xx.voted'],
      outcomeEmits: { grant: ['xx.granted'], deny: ['xx.refused'] },
    }
    expect(outcomeEvents(t, 'deny')).toEqual(['xx.voted', 'xx.refused'])
    expect(outcomeEvents(t, null)).toEqual(['xx.voted'])
  })
})
