import { NH_PACK } from '@packs/nh'
import { PACK_CODE } from '@packs/nh/code'
import { NH_SOURCE } from '@packs/nh/source'
import { describe, expect, it } from 'vitest'
import { statePackFrom } from '@/features/packs/source/statePackFrom'
import { dataOf, packYamlFiles } from '@/test/packSource'

const REBUILT = statePackFrom(NH_SOURCE, PACK_CODE)
const NH_LINK_KIND_FILES = ['linkKinds/holdKinds.yaml', 'linkKinds/caseLinkKinds.yaml']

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

  it('reads the pack from its generated source', () =>
    expect(NH_PACK.manifest).toBe(NH_SOURCE.manifest))

  it('lists every split list run in spread order', () =>
    expect(packYamlFiles('packs/nh', 'manifest.linkKinds')).toEqual(NH_LINK_KIND_FILES))
})
