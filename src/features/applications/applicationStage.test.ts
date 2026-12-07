import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { isFinished, isInForce, isSuspendedStage, isUnderReview, stageOf } from './applicationStage'

type Category = Parameters<typeof stageOf>[0]['stateCategory']
const UNREAD = { recordedEntry: null, suspended: false }
const pinned = (state: string, stateCategory: Category, suspended = false) =>
  stageOf({
    state,
    stateCategory,
    lifecycleKey: 'xx.permit',
    lifecycleVersion: 1,
    ...UNREAD,
    suspended,
  })

beforeAll(() => setActivePackForTest(XX_LIFECYCLE))
afterAll(() => setActivePackForTest(null))

describe('the stage of an application', () => {
  it('reads a suspending hold on an active permit as a suspension', () => {
    expect(pinned('issued', 'active', true)).toEqual({
      category: 'active',
      draft: false,
      entered: null,
      suspended: true,
    })
    expect(isSuspendedStage(pinned('issued', 'active', true))).toBe(true)
    expect(isInForce(pinned('issued', 'active', true))).toBe(false)
    expect(isInForce(pinned('issued', 'active'))).toBe(true)
  })

  it('reads no suspension outside the active category', () =>
    expect(pinned('expired', 'closed_other', true).suspended).toBe(false))

  it('keeps the entering move of a held case outside the active category', () =>
    expect(pinned('expired', 'closed_other', true).entered).toBe('expire'))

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
      ...UNREAD,
    })
    expect(draft).toEqual({ category: 'intake', draft: true, entered: null, suspended: false })
    expect(isUnderReview(draft)).toBe(false)
    expect(isFinished(draft)).toBe(false)
    expect(isUnderReview(pinned('under_review', 'open'))).toBe(true)
    expect(isFinished(pinned('denied', 'closed_denied'))).toBe(true)
  })

  it('refuses an application with no lifecycle', () =>
    expect(() =>
      stageOf({
        state: 'issued',
        stateCategory: 'active',
        lifecycleKey: null,
        lifecycleVersion: null,
        ...UNREAD,
      }),
    ).toThrow('has no lifecycle'))
})
