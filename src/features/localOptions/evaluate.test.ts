import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { XX_LOCAL_OPTIONS, XX_NO_BUILDING_LOCAL_OPTIONS } from '@/test/packs/xx/localOptions'
import {
  classificationOpen,
  conditionHolds,
  defaultLocalOptionsBody,
  defaultOptionValues,
  normaliseLocalOptions,
  provisionKindOpen,
} from './evaluate'

describe('local option evaluation', () => {
  it('defaults to the declared values', () => {
    expect(defaultOptionValues(XX_LOCAL_OPTIONS)).toEqual({
      'xx.permits_issued': true,
      'xx.code': 'xx.code.a',
    })
    expect(defaultLocalOptionsBody(XX_LOCAL_OPTIONS)).toEqual({
      key: 'default',
      values: { 'xx.permits_issued': true, 'xx.code': 'xx.code.a' },
      facts: { 'xx.households': null },
    })
  })

  it('defaults NH to permits on and its single code', () => {
    const nh = packById('nh').manifest.localOptions
    expect(defaultOptionValues(nh)).toEqual({
      building_permits: true,
      building_code_choice: 'state_code',
    })
  })

  it('normalises a stored body to the declaration', () => {
    expect(
      normaliseLocalOptions(
        { key: 'default', values: { 'xx.code': null, gone: true }, facts: { gone: 3 } },
        XX_LOCAL_OPTIONS,
      ),
    ).toEqual({
      key: 'default',
      values: { 'xx.permits_issued': true, 'xx.code': null },
      facts: { 'xx.households': null },
    })
  })

  it('closes a gated classification only while its option is off', () => {
    const off = { 'xx.permits_issued': false }
    expect(classificationOpen('xx.building_permit', off, XX_LOCAL_OPTIONS)).toBe(false)
    expect(classificationOpen('xx.trade_permit', off, XX_LOCAL_OPTIONS)).toBe(true)
    expect(classificationOpen(undefined, off, XX_LOCAL_OPTIONS)).toBe(true)
    expect(classificationOpen('xx.building_permit', {}, XX_LOCAL_OPTIONS)).toBe(true)
  })

  it('opens the building code kind only while a code is chosen', () => {
    expect(provisionKindOpen('building_code', { 'xx.code': null }, XX_LOCAL_OPTIONS)).toBe(false)
    expect(provisionKindOpen('building_code', { 'xx.code': 'xx.code.b' }, XX_LOCAL_OPTIONS)).toBe(
      true,
    )
    expect(provisionKindOpen('building_code', {}, XX_NO_BUILDING_LOCAL_OPTIONS)).toBe(false)
    expect(
      provisionKindOpen('building_code', {}, { options: [], townFacts: [], constraints: [] }),
    ).toBe(true)
  })

  it('holds a condition by option value, and never for none', () => {
    expect(
      conditionHolds(
        { option: 'xx.permits_issued', is: false },
        { 'xx.permits_issued': false },
        XX_LOCAL_OPTIONS,
      ),
    ).toBe(true)
    expect(
      conditionHolds(
        { option: 'xx.code', in: ['xx.code.a'] },
        { 'xx.code': 'xx.code.b' },
        XX_LOCAL_OPTIONS,
      ),
    ).toBe(false)
    expect(
      conditionHolds(
        { option: 'xx.code', in: ['xx.code.a', 'xx.code.b'] },
        { 'xx.code': null },
        XX_LOCAL_OPTIONS,
      ),
    ).toBe(false)
    expect(conditionHolds({ option: 'xx.code', in: ['xx.code.a'] }, {}, XX_LOCAL_OPTIONS)).toBe(
      true,
    )
  })
})
