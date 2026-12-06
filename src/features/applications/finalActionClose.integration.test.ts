import { NH_CLASSIFICATIONS } from '@packs/nh/classifications'
import { describe, expect, it } from 'vitest'
import { isTransitionAllowed } from '@/features/applications/states'
import { boardTypeBody } from '@/test/boardFixtures'

describe('closing a decided application on core states', () => {
  it('offers no close move to a decided NH site plan', () => {
    const nhSitePlan = boardTypeBody('nh.pb_site_plan', 'SPR', 'SPR')
    expect(NH_CLASSIFICATIONS.some((c) => c.key === 'nh.pb_site_plan')).toBe(true)
    expect(isTransitionAllowed('decided', 'closed', nhSitePlan.workflow)).toBe(false)
  })
})
