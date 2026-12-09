import { describe, expect, it } from 'vitest'
import { statePackFrom } from '@/features/packs/source/statePackFrom'
import { dataOf, packYamlFiles } from '@/test/packSource'
import { KY_ADJOINS_OTHER_JURISDICTION, KY_ADMINISTRATIVE_OFFICIAL_ROLE, PACK_CODE } from './code'
import { KY_PACK } from './index'
import { KY_SOURCE } from './source'

const REBUILT = statePackFrom(KY_SOURCE, PACK_CODE)

const KY_LINK_KIND_FILES = ['linkKinds/lifecycleRoles.yaml', 'linkKinds/caseLinkKinds.yaml']

const KY_LIFECYCLE_FILES = [
  'lifecycles/permit.yaml',
  'lifecycles/boards.yaml',
  'lifecycles/plat.yaml',
  'lifecycles/mapAmendment.yaml',
  'lifecycles/appeals.yaml',
  'lifecycles/buildingAppeals.yaml',
  'lifecycles/courtPetition.yaml',
  'lifecycles/enforcement.yaml',
  'lifecycles/citations.yaml',
  'lifecycles/inspections.yaml',
  'lifecycles/records.yaml',
]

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

  it('reads the pack from its generated source', () =>
    expect(KY_PACK.manifest).toBe(KY_SOURCE.manifest))

  it('lists every split list run in spread order', () =>
    expect(packYamlFiles('packs/ky', 'manifest.linkKinds')).toEqual(KY_LINK_KIND_FILES))

  it('keeps the lifecycles in spread order across the split appeals module', () =>
    expect(packYamlFiles('packs/ky', 'manifest.lifecycles')).toEqual(KY_LIFECYCLE_FILES))

  it('declares the keys its abutter code names', () => {
    expect(KY_SOURCE.manifest.agencyRecipients.map((r) => r.key)).toContain(
      KY_ADMINISTRATIVE_OFFICIAL_ROLE,
    )
    expect(KY_SOURCE.manifest.determinations.map((d) => d.key)).toContain(
      KY_ADJOINS_OTHER_JURISDICTION,
    )
  })
})
