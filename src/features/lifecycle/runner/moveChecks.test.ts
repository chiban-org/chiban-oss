import { describe, expect, it } from 'vitest'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { XX_REVIEW_PROCESS } from '@/test/packs/xx/lifecycle'
import { XX_PERMIT_LIFECYCLE } from '@/test/packs/xx/permitLifecycle'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'
import { deciderFits, outcomeEvents, recorderMayRecord, targetFor } from './moveChecks'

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

  it('lets the system record an engine-only purpose as the engine', () => {
    const find = (key: string) => XX_PERMIT_LIFECYCLE.transitions.find((t) => t.key === key)!
    const input = (decider: 'operation_of_law' | 'official') => ({
      case: { kind: 'application' as const, id: 'a1' },
      transitionKey: 'expire',
      expectedRowVersion: 1,
      payload: {},
      effectiveOn: '2027-09-13' as CivilDate,
      decidedBy: { kind: 'reserved' as const, actor: decider },
      recordedBy: { kind: 'system' as const, job: 'clocks.daily' },
    })
    expect(recorderMayRecord(input('operation_of_law'), find('expire'))).toBe('system_engine')
    expect(recorderMayRecord(input('official'), find('expire'))).toBe('forbidden')
    expect(recorderMayRecord(input('operation_of_law'), find('close'))).toBe('forbidden')
  })
})
