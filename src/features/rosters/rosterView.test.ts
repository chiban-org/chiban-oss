import { describe, expect, it } from 'vitest'
import { EMPTY_REGIONAL_CONTACTS } from '@/features/boards/regionalContactsSchema'
import { packById, withPackForTest } from '@/features/packs/registry'
import { contactLines, landRecordsText } from '@/features/rosters/rosterView'
import type { CivilDate } from '@/types/civilDate'

describe('landRecordsText', () => {
  it('names the day the land records were last checked', () => {
    expect(
      landRecordsText({ state: 'reviewed', reviewedOn: '2026-11-04' as CivilDate, ageDays: 3 }),
    ).toBe('Land records checked for new restrictions on November 4, 2026')
  })

  it('says when the land records have never been checked', () => {
    expect(landRecordsText({ state: 'never_reviewed', reviewedOn: null, ageDays: null })).toBe(
      'Land records not yet checked for restrictions',
    )
  })
})

const STORED_DES = {
  name: 'NH Department of Environmental Services',
  mailingAddress: '1 Example Way, Alder Valley NH 03999',
}

describe('contactLines agency rows', () => {
  it('lists NH DES with its stored contact under NH', () =>
    withPackForTest(packById('nh'), () => {
      const rows = contactLines({ ...EMPTY_REGIONAL_CONTACTS, agencies: { nh_des: STORED_DES } })
      expect(rows.at(-1)).toEqual({
        role: 'NH DES',
        lines: ['NH Department of Environmental Services, 1 Example Way, Alder Valley NH 03999'],
      })
    }))

  it('lists Maine DEP with no contact under Maine', () =>
    withPackForTest(packById('me'), () => {
      const rows = contactLines({ ...EMPTY_REGIONAL_CONTACTS, agencies: { nh_des: STORED_DES } })
      expect(rows.at(-1)).toEqual({ role: 'Maine DEP', lines: [] })
      expect(rows.map((r) => r.role)).not.toContain('NH DES')
    }))
})
