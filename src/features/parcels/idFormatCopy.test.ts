import { describe, expect, it } from 'vitest'
import { errorCopy } from '@/server/actionRunner'
import { ID_FORMATS_SETTINGS_PATH, unknownFormatSentence } from './idFormatCopy'

describe('parcel ID format copy', () => {
  it('names the unknown format and points to the settings screen', () => {
    expect(unknownFormatSentence('cama15')).toContain('cama15')
    expect(unknownFormatSentence('cama15')).toContain(ID_FORMATS_SETTINGS_PATH)
  })

  it('replaces the bare unknown format error in forms', () => {
    expect(errorCopy('unknown_format')).toContain('Parcel ID formats')
  })
})
