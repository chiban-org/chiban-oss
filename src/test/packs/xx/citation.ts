import type { StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_CODE_BOARD_TYPE = {
  key: 'code_board',
  function: 'enforcement',
  article: 'a',
  label: 'Vellmora Code Board',
  defaultShortName: 'Code Board',
  shortLabel: 'Code Board',
  abbreviation: 'VCB',
  description: 'Hears code citations.',
} as const

export const XX_WITH_CODE_BOARD: StatePack = xxPackWith({
  manifest: {
    boardTypes: [...XX_PACK.manifest.boardTypes, XX_CODE_BOARD_TYPE],
  },
})
