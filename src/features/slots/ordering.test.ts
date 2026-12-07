import { describe, expect, it } from 'vitest'
import { orderingIssues } from '@/features/slots/ordering'
import type { OrderingConstraint } from '@/features/slots/slotSettings'
import { XX_ORDERING_SLOT, XX_REVIEW_ORDER } from '@/test/packs/xx/orderingSlots'

const SLOTS = [XX_ORDERING_SLOT]

function c(before: string, after: string): OrderingConstraint {
  return { slot: XX_REVIEW_ORDER, before: `xx.${before}_review`, after: `xx.${after}_review` }
}

describe('orderingIssues (24 V.S.A. § 4462)', () => {
  it('finds a cycle', () =>
    expect(
      orderingIssues([c('site_plan', 'conditional_use'), c('conditional_use', 'site_plan')], SLOTS),
    ).toEqual([
      'Review order Combined review has a cycle: Site plan review before Conditional use review before Site plan review.',
    ]))

  it('accepts an order without a cycle', () =>
    expect(orderingIssues([c('site_plan', 'conditional_use')], SLOTS)).toEqual([]))

  it('refuses a review kind the slot does not declare', () =>
    expect(orderingIssues([c('site_plan', 'wetland')], SLOTS)).toEqual([
      'Review order Combined review has no review xx.wetland_review.',
    ]))
})
