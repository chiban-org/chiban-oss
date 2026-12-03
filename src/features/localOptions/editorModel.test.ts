import { describe, expect, it } from 'vitest'
import { configIssueCopy } from '@/features/config/issueCopy'
import { configKindDescription, configKindLabel } from '@/features/config/kindLabels'
import { localOptionEditorModel, localOptionNoun } from '@/features/localOptions/editorModel'
import { packById, withPackForTest } from '@/features/packs/registry'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { XX_CODE_OPTION, XX_NO_BUILDING_LOCAL_OPTIONS } from '@/test/packs/xx/localOptions'

function fixedness(decl: Parameters<typeof localOptionEditorModel>[0]) {
  return localOptionEditorModel(decl).flatMap((f) =>
    f.kind === 'choice' ? [[f.name, f.fixed]] : [],
  )
}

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

  it('lets staff adopt an option with one named choice, a none label and a null default', () => {
    const single = {
      options: [
        {
          ...XX_CODE_OPTION,
          choices: [{ key: 'xx.code.a', label: 'Vellmora Code A' }],
          default: null,
        },
      ],
      townFacts: [],
      constraints: [],
    }
    expect(fixedness(single)).toEqual([['values.xx.code', false]])
  })

  it('keeps fixed an option with nothing to pick between', () => {
    expect(fixedness(XX_NO_BUILDING_LOCAL_OPTIONS)).toEqual([['values.xx.code', true]])
    expect(fixedness(packById('nh').manifest.localOptions)).toEqual([
      ['values.building_code_choice', true],
    ])
    expect(fixedness(packById('me').manifest.localOptions)).toEqual([
      ['values.building_code_choice', false],
    ])
  })

  it('carries help text and the parent option of a child option', () => {
    const field = localOptionEditorModel(XX_CITATION.manifest.localOptions).find(
      (f) => f.name === 'values.xx.code_board_zoning',
    )
    expect(field).toMatchObject({
      help: 'Whether the code board may hear zoning citations is unsettled in Vellmora.',
      requires: { label: 'The town has a code board' },
    })
  })

  it.each(['nh', 'me'])('gives every %s option no help and no parent', (id) => {
    for (const field of localOptionEditorModel(packById(id).manifest.localOptions)) {
      if (field.kind === 'fact') continue
      expect([field.name, field.help, field.requires]).toEqual([field.name, null, null])
    }
  })
})
