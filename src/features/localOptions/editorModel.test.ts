import { describe, expect, it } from 'vitest'
import { configIssueCopy } from '@/features/config/issueCopy'
import { configKindDescription, configKindLabel } from '@/features/config/kindLabels'
import { localOptionNoun } from '@/features/localOptions/editorModel'
import { packById, withPackForTest } from '@/features/packs/registry'
import { XX_PACK } from '@/test/packs/xx'

describe('local option editor model', () => {
  it('words NH issue nouns as before', () => {
    const nh = packById('nh').manifest.localOptions
    expect(localOptionNoun(nh, ['values', 'building_permits'])).toBe(
      'whether the town issues building permits',
    )
    expect(localOptionNoun(nh, ['values', 'building_code_choice'])).toBe(
      'the building code the town enforces',
    )
    expect(localOptionNoun(packById('me').manifest.localOptions, ['facts', 'residents'])).toBe(
      'the number of residents',
    )
  })

  it('reads the section title and description from the pack', () => {
    withPackForTest(packById('nh'), () => {
      expect(configKindLabel('local_options')).toBe('Building permits and code')
      expect(configKindDescription('local_options')).toBe(
        'Whether the town issues building permits and which building code it enforces.',
      )
    })
    withPackForTest(XX_PACK, () => expect(configKindLabel('local_options')).toBe('Local options'))
  })

  it('words a too-large residents count for Maine', () => {
    withPackForTest(packById('me'), () => {
      expect(
        configIssueCopy('local_options', {
          code: 'too_big',
          origin: 'number',
          maximum: 10_000_000,
          inclusive: true,
          path: ['facts', 'residents'],
          message: 'Too big',
        }).message,
      ).toBe('Enter the number of residents of 10000000 or less.')
    })
  })
})
