import { describe, expect, it } from 'vitest'
import { statePackFrom } from '@/features/packs/source/statePackFrom'
import { dataOf } from '@/test/packSource'
import { PACK_CODE } from './code'
import { KY_PACK } from './index'
import { KY_SOURCE } from './source'

const REBUILT = statePackFrom(KY_SOURCE, PACK_CODE)

describe('ky generated source', () => {
  it('rebuilds the pack from its generated source', () =>
    expect(dataOf(REBUILT)).toStrictEqual(dataOf(KY_PACK)))

  it('keeps every holiday', () => {
    for (let year = 2020; year <= 2040; year += 1)
      expect(REBUILT.holidays(year)).toEqual(KY_PACK.holidays(year))
  })

  it('keeps every default license type', () => {
    for (const key of [...KY_PACK.starters.map((s) => s.applicationType.key), 'ZZ'])
      expect(REBUILT.defaultLicenseType(key)).toBe(KY_PACK.defaultLicenseType(key))
  })
})
