import { describe, expect, it } from 'vitest'
import { regionalSectionLine } from '@/app/(staff)/staff/notice-contacts/ContactSections'
import { EMPTY_REGIONAL_CONTACTS } from '@/features/boards/regionalContactsSchema'
import { editorAgencies } from '@/features/config/editorContext'
import { packById, withPackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { contactLines, localContactLines } from '@/features/rosters/rosterView'
import { XX_PACK } from '@/test/packs/xx'
import { localOfficials, regionalAgencies } from './agencies'

const XX_WITH_LOCAL_OFFICIAL: StatePack = {
  ...XX_PACK,
  manifest: {
    ...XX_PACK.manifest,
    agencyRecipients: [
      ...XX_PACK.manifest.agencyRecipients,
      {
        key: 'zoning_officer',
        label: 'Zoning officer',
        shortLabel: 'Zoning officer',
        scope: 'local',
      },
    ],
  },
}

const STORED = {
  ...EMPTY_REGIONAL_CONTACTS,
  agencies: { zoning_officer: { name: 'Robin Vale', mailingAddress: '1 Town Hall Way' } },
}

describe('agency recipients scoped as local officials', () => {
  it('keeps a local official out of the regional contacts and lists it in its own group', () =>
    withPackForTest(XX_WITH_LOCAL_OFFICIAL, () => {
      expect(regionalAgencies().map((a) => a.key)).toEqual(['water_office'])
      expect(localOfficials().map((a) => a.key)).toEqual(['zoning_officer'])
      expect(contactLines(STORED).map((c) => c.role)).toEqual([
        'Regional planning commission',
        'Affected municipalities',
        'Water Office',
      ])
      expect(localContactLines(STORED)).toEqual([
        { role: 'Zoning officer', lines: ['Robin Vale, 1 Town Hall Way'] },
      ])
      expect(regionalSectionLine()).toBe(
        'Regional contacts are used only when an application has regional impact. The Water Office address is used on any notice that names Water Office.',
      )
      expect(editorAgencies()).toEqual([
        { key: 'water_office', label: 'Vellmora Water Office', scope: 'regional' },
        { key: 'zoning_officer', label: 'Zoning officer', scope: 'local' },
      ])
    }))

  it('treats NH and Maine agencies as regional', () => {
    for (const id of ['nh', 'me']) {
      withPackForTest(packById(id), () => {
        expect(localOfficials()).toEqual([])
        expect(localContactLines(EMPTY_REGIONAL_CONTACTS)).toEqual([])
      })
    }
  })

  it('makes the Kentucky administrative official a local official', () =>
    withPackForTest(packById('ky'), () => {
      expect(localOfficials().map((a) => a.key)).toEqual(['administrative_official'])
      expect(regionalAgencies()).toEqual([])
      expect(regionalSectionLine()).toBe('Used only when an application has regional impact.')
    }))
})
