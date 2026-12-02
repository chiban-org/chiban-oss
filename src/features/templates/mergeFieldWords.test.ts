import { describe, expect, it } from 'vitest'
import { NEUTRAL_PACK_TEXT } from '@/features/packs/neutralPackText'
import { packById, withPackForTest } from '@/features/packs/registry'
import { packVocabulary } from '@/features/packs/vocabulary'
import { XX_PACK } from '@/test/packs/xx'
import { mergeFieldLabelsFor } from './mergeFieldWords'

const CHAIR_NAME = 'signer.planning_board_chair.name'

describe('planning chair merge field label', () => {
  it('names the planning chair after the pack planning board', () => {
    expect(withPackForTest(XX_PACK, () => mergeFieldLabelsFor(packVocabulary())[CHAIR_NAME])).toBe(
      'Vellmora Land Board chair name',
    )
  })

  it('keeps NH, Maine and the neutral fallback at Planning Board', () => {
    expect(
      withPackForTest(packById('nh'), () => mergeFieldLabelsFor(packVocabulary())[CHAIR_NAME]),
    ).toBe('Planning Board chair name')
    expect(
      withPackForTest(packById('me'), () => mergeFieldLabelsFor(packVocabulary())[CHAIR_NAME]),
    ).toBe('Planning Board chair name')
    expect(NEUTRAL_PACK_TEXT.vocabulary.planningBoardLabel).toBe('Planning Board')
  })
})
