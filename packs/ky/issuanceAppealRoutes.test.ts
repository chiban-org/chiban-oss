import { describe, expect, it } from 'vitest'
import { issuanceRoutesFor } from '@/features/appeals/permitAppeals'
import { withPackForTest } from '@/features/packs/registry'
import { KY_PACK } from './index'

const routesFor = (lifecycleKey: string, classification: string) =>
  withPackForTest(KY_PACK, () =>
    issuanceRoutesFor({ lifecycleKey, classification }, 'issue').map((r) => r.key),
  )

describe('the Kentucky appeals of an issued permit', () => {
  it.each([
    ['ky.permit', 'ky.bp_commercial'],
    ['ky.permit', 'ky.bp_single_family'],
  ])('offer a building permit both the zoning and the building code appeal (%s, %s)', (lifecycle, classification) =>
    expect(routesFor(lifecycle, classification)).toEqual([
      'ky.issuance_appeal',
      'ky.building_appeal',
    ]))

  it('offers an electrical permit only the building code appeal', () =>
    expect(routesFor('ky.electrical_permit', 'ky.electrical')).toEqual(['ky.building_appeal']))

  it.each([
    ['ky.board_of_adjustment', 'ky.boa_variance'],
    ['ky.board_of_adjustment', 'ky.boa_conditional_use'],
    ['ky.board_of_adjustment', 'ky.boa_admin_appeal'],
    ['ky.plat', 'ky.plat_preliminary'],
    ['ky.plat', 'ky.plat_final'],
  ])('offers no issuance appeal on a board approval or plat (%s, %s)', (lifecycle, classification) =>
    expect(routesFor(lifecycle, classification)).toEqual([]))
})
