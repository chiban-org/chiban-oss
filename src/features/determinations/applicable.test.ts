import { describe, expect, it } from 'vitest'
import {
  applicableDeterminationKeys,
  classificationScope,
} from '@/features/determinations/applicable'
import { classificationOf } from '@/features/packs/probes/probe'
import { packById, withPackForTest } from '@/features/packs/registry'
import {
  xxWetlandLeadPack,
  xxWetlandRoleAndReceiptNoticePack,
  xxWetlandRoleOnlyPack,
  xxWetlandStandaloneClockPack,
} from '@/test/packs/xx/wetlandLead'

describe('applicableDeterminationKeys', () => {
  it('lists a determination named only by a clock length case and a conditional role', () =>
    withPackForTest(xxWetlandLeadPack(), () => {
      const variance = classificationOf('xx.board_variance')
      expect(applicableDeterminationKeys(classificationScope(variance))).toEqual([
        'xx.wetland_buffer',
      ])
      expect(applicableDeterminationKeys(classificationScope(variance), 'before_hearing')).toEqual([
        'xx.wetland_buffer',
      ])
      expect(applicableDeterminationKeys(classificationScope(variance), 'on_receipt')).toEqual([])
    }))

  it('lists no determination for a classification that never reads one', () =>
    withPackForTest(packById('nh'), () => {
      expect(
        applicableDeterminationKeys(classificationScope(classificationOf('nh.building_permit'))),
      ).toEqual([])
    }))

  it('names DES proximity for a site plan and not for a variance', () =>
    withPackForTest(packById('nh'), () => {
      expect(
        applicableDeterminationKeys(classificationScope(classificationOf('nh.pb_site_plan'))),
      ).toContain('nh.des_proximity')
      expect(
        applicableDeterminationKeys(classificationScope(classificationOf('nh.zba_variance'))),
      ).not.toContain('nh.des_proximity')
    }))

  it('names source water on receipt in Maine', () =>
    withPackForTest(packById('me'), () => {
      const subdivision = classificationOf('me.pb_subdivision')
      expect(applicableDeterminationKeys(classificationScope(subdivision), 'on_receipt')).toContain(
        'me.source_water',
      )
      expect(
        applicableDeterminationKeys(classificationScope(subdivision), 'before_hearing'),
      ).not.toContain('me.source_water')
    }))

  it('lists a determination named only by a conditional abutter role', () =>
    withPackForTest(xxWetlandRoleOnlyPack(), () => {
      const variance = classificationOf('xx.board_variance')
      expect(applicableDeterminationKeys(classificationScope(variance))).toEqual([
        'xx.wetland_buffer',
      ])
      expect(applicableDeterminationKeys(classificationScope(variance), 'before_hearing')).toEqual([
        'xx.wetland_buffer',
      ])
    }))

  it('lists a determination named only by a standalone clock rule', () =>
    withPackForTest(xxWetlandStandaloneClockPack(), () => {
      const variance = classificationOf('xx.board_variance')
      expect(applicableDeterminationKeys(classificationScope(variance))).toEqual([
        'xx.wetland_buffer',
      ])
      expect(applicableDeterminationKeys(classificationScope(variance), 'before_hearing')).toEqual([
        'xx.wetland_buffer',
      ])
    }))

  it('keeps a role-named determination off the board panel when a receipt notice names it', () =>
    withPackForTest(xxWetlandRoleAndReceiptNoticePack(), () => {
      const variance = classificationOf('xx.board_variance')
      expect(applicableDeterminationKeys(classificationScope(variance), 'on_receipt')).toEqual([
        'xx.wetland_buffer',
      ])
      expect(applicableDeterminationKeys(classificationScope(variance), 'before_hearing')).toEqual(
        [],
      )
    }))
})
