import type { BoardType, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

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
  manifest: { boardTypes: [...XX_PACK.manifest.boardTypes, XX_COUNCIL_TYPE] },
})
