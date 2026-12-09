import { NH_PACK } from '@packs/nh'
import { PACK_CODE } from '@packs/nh/code'
import { NH_SOURCE } from '@packs/nh/source'
import { describe, expect, it } from 'vitest'
import { statePackFrom } from '@/features/packs/source/statePackFrom'
import { dataOf } from '@/test/packSource'

const REBUILT = statePackFrom(NH_SOURCE, PACK_CODE)

describe('the NH generated source', () => {
  it('rebuilds the pack from its generated source', () =>
    expect(dataOf(REBUILT)).toStrictEqual(dataOf(NH_PACK)))

  it('keeps every holiday', () => {
    for (let year = 2020; year <= 2040; year += 1)
      expect(REBUILT.holidays(year)).toEqual(NH_PACK.holidays(year))
  })

  it('keeps every default license type', () => {
    for (const key of [...NH_PACK.starters.map((s) => s.applicationType.key), 'ZZ'])
      expect(REBUILT.defaultLicenseType(key)).toBe(NH_PACK.defaultLicenseType(key))
  })
})
