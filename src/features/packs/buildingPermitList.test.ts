import { describe, expect, it } from 'vitest'
import { censusBuildingClassifications } from '@/features/census/classify'
import { packById, withPackForTest } from '@/features/packs/registry'
import { isBuildingPermit } from '@/features/packs/roles'
import { XX_TWO_BUILDING_PERMITS } from '@/test/packs/xx/twoBuildingPermits'

describe('building permit classifications', () => {
  it('treats every listed classification as a building permit', () => {
    withPackForTest(XX_TWO_BUILDING_PERMITS, () => {
      expect(isBuildingPermit('xx.building_permit')).toBe(true)
      expect(isBuildingPermit('xx.trade_permit')).toBe(true)
      expect(censusBuildingClassifications()).toEqual(['xx.building_permit', 'xx.trade_permit'])
    })
  })

  it('keeps NH and Maine to one building permit classification', () => {
    expect(packById('nh').manifest.roles.classifications.buildingPermit).toEqual([
      'nh.building_permit',
    ])
    expect(packById('me').manifest.roles.classifications.buildingPermit).toEqual([
      'me.building_permit',
    ])
  })
})
