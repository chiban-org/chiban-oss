import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { isFinished, isInForce, isSuspendedStage, isUnderReview, stageOf } from './applicationStage'

const pinned = (state: string, stateCategory: Parameters<typeof stageOf>[0]['stateCategory']) =>
  stageOf({ state, stateCategory, lifecycleKey: 'xx.permit', lifecycleVersion: 1 })

beforeAll(() => setActivePackForTest(XX_LIFECYCLE))
afterAll(() => setActivePackForTest(null))

describe('the stage of an application', () => {
  it('tells a suspension from a permit in force by the move that enters the state', () => {
    expect(pinned('suspended', 'active')).toEqual({
      category: 'active',
      draft: false,
      entered: 'suspend',
    })
    expect(isSuspendedStage(pinned('suspended', 'active'))).toBe(true)
    expect(isInForce(pinned('suspended', 'active'))).toBe(false)
    expect(isInForce(pinned('issued', 'active'))).toBe(true)
  })

  it('tells an expiry from a withdrawal inside the closed-other category', () => {
    expect(pinned('expired', 'closed_other').entered).toBe('expire')
    expect(pinned('withdrawn', 'closed_other').entered).toBe('withdraw')
  })

  it('reads a draft as filing, not under review, and not finished', () => {
    const draft = stageOf({
      state: 'draft',
      stateCategory: 'intake',
      lifecycleKey: 'xx.permit',
      lifecycleVersion: 1,
    })
    expect(draft).toEqual({ category: 'intake', draft: true, entered: null })
    expect(isUnderReview(draft)).toBe(false)
    expect(isFinished(draft)).toBe(false)
    expect(isUnderReview(pinned('under_review', 'open'))).toBe(true)
    expect(isFinished(pinned('denied', 'closed_denied'))).toBe(true)
  })

  it('reads the stage of an unpinned case from its core state key', () => {
    const unpinned = (
      state: string,
      stateCategory: Parameters<typeof stageOf>[0]['stateCategory'],
    ) => stageOf({ state, stateCategory, lifecycleKey: null, lifecycleVersion: null })
    expect(isSuspendedStage(unpinned('suspended', 'active'))).toBe(true)
    expect(isInForce(unpinned('issued', 'active'))).toBe(true)
    expect(unpinned('expired', 'closed_other').entered).toBe('expire')
    expect(unpinned('withdrawn', 'closed_other').entered).toBe('withdraw')
  })
})
