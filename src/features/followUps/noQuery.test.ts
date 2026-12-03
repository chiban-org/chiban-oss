import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { loadFollowUpsPanel } from '@/features/followUps/panelData'
import { restrictionFeeRefundDue } from '@/features/followUps/refundDue'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import { loadPermitReviewPanel } from '@/features/permitReview/panelData'
import { unqueryable } from '@/test/unqueryable'

const signal = new AbortController().signal
const staffActor: Actor = { userId: 'staff-user', kind: 'staff', roles: ['staff'] }

async function loadersAnswerNullWithoutQuerying(): Promise<void> {
  expect(await loadFollowUpsPanel(unqueryable, staffActor, 'any-application', signal)).toBeNull()
  expect(await restrictionFeeRefundDue(unqueryable, 'any-application', signal)).toBeNull()
  expect(await loadPermitReviewPanel(unqueryable, staffActor, 'any-application', signal)).toBeNull()
}

describe('follow-up loaders under nh', () => {
  it('answer null without querying', async () => {
    await loadersAnswerNullWithoutQuerying()
  })
})

describe('follow-up loaders under me', () => {
  beforeEach(() => {
    setActivePackForTest(packById('me'))
  })
  afterEach(() => {
    setActivePackForTest(null)
  })

  it('answer null without querying', async () => {
    await loadersAnswerNullWithoutQuerying()
  })
})
