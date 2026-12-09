import { describe, expect, it } from 'vitest'
import { statePackFrom } from '@/features/packs/source/statePackFrom'
import { dataOf, packYamlFiles } from '@/test/packSource'
import { PACK_CODE } from './code'
import { ME_PACK } from './index'
import { ME_SOURCE } from './source'

const REBUILT = statePackFrom(ME_SOURCE, PACK_CODE)
const ME_LINK_KIND_FILES = ['linkKinds/linkKinds.yaml', 'linkKinds/caseLinkKinds.yaml']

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

  it('reads the pack from its generated source', () =>
    expect(ME_PACK.manifest).toBe(ME_SOURCE.manifest))

  it('lists every split list run in spread order', () =>
    expect(packYamlFiles('packs/me', 'manifest.linkKinds')).toEqual(ME_LINK_KIND_FILES))
})
