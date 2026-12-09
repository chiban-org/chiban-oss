import { describe, expect, it } from 'vitest'
import { statePackFrom } from '@/features/packs/source/statePackFrom'
import { dataOf } from '@/test/packSource'
import { PACK_CODE } from './code'
import { ME_PACK } from './index'
import { ME_SOURCE } from './source'

const REBUILT = statePackFrom(ME_SOURCE, PACK_CODE)

describe('me pack source', () => {
  it('rebuilds the pack from its generated source', () =>
    expect(dataOf(REBUILT)).toStrictEqual(dataOf(ME_PACK)))

  it('keeps every holiday', () => {
    for (let year = 2020; year <= 2040; year += 1)
      expect(REBUILT.holidays(year)).toEqual(ME_PACK.holidays(year))
  })

  it('keeps every default license type', () => {
    for (const key of [...ME_PACK.starters.map((s) => s.applicationType.key), 'ZZ'])
      expect(REBUILT.defaultLicenseType(key)).toBe(ME_PACK.defaultLicenseType(key))
  })
})
