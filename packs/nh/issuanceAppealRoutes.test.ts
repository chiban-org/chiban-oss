import { describe, expect, it } from 'vitest'
import { issuanceRoutesFor } from '@/features/appeals/permitAppeals'
import { withPackForTest } from '@/features/packs/registry'
import { NH_PACK } from './index'

const routesFor = (lifecycleKey: string, classification: string) =>
  withPackForTest(NH_PACK, () =>
    issuanceRoutesFor({ lifecycleKey, classification }, 'issue').map((r) => r.key),
  )

describe('the New Hampshire issuance appeal', () => {
  it.each([
    ['nh.building_permit', 'nh.building_permit'],
    ['nh.permit', 'nh.trade_permit'],
    ['nh.permit', 'nh.local_zoning_permit'],
    ['nh.permit', 'nh.local_permit_other'],
  ])('serves a permit the administrative officer issues (%s, %s)', (lifecycle, classification) =>
    expect(routesFor(lifecycle, classification)).toEqual(['nh.issuance_appeal']))

  it.each([
    ['nh.zba', 'nh.zba_variance'],
    ['nh.zba', 'nh.zba_special_exception'],
    ['nh.planning_board', 'nh.pb_site_plan'],
    ['nh.design_review', 'nh.pb_design_review'],
  ])('serves no board approval (%s, %s)', (lifecycle, classification) =>
    expect(routesFor(lifecycle, classification)).toEqual([]))
})
