import type { BoardType, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_MA_CLASSIFICATION } from './mapAmendmentRules'
import { XX_OPTIONAL_HEARING, xxPackWith } from './variants'

export const XX_COUNCIL_TYPE: BoardType = {
  key: 'council',
  function: 'legislative',
  article: 'a',
  label: 'Vellmora Council',
  defaultShortName: 'Council',
  shortLabel: 'Council',
  abbreviation: 'Council',
  description: 'Fictional.',
}

export const XX_MAP_AMENDMENT: StatePack = xxPackWith({
  manifest: {
    boardTypes: [...XX_PACK.manifest.boardTypes, XX_COUNCIL_TYPE],
    classifications: [...XX_OPTIONAL_HEARING.manifest.classifications, XX_MA_CLASSIFICATION],
  },
})
