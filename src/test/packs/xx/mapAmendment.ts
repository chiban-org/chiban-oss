import type { AppealRoute, BoardType, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_MA_OPTIONS } from './mapAmendmentOptions'
import { XX_MA_CLASSIFICATION, XX_MA_RULES } from './mapAmendmentRules'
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

const RULES = [...XX_PACK.manifest.rules, ...XX_MA_RULES]

const COURT_CITATION = {
  label: 'Vellmora Permit Act 42',
  url: 'https://laws.example/vellmora/permit-act',
}

export const XX_MA_ROUTES: AppealRoute[] = [
  {
    from: 'legislative_decision',
    to: 'court_petition',
    windowRuleKey: 'xx.appeal.map_court',
    citation: COURT_CITATION,
  },
  {
    from: 'planning_decision',
    to: 'court_petition',
    windowRuleKey: 'xx.appeal.map_court',
    citation: COURT_CITATION,
  },
]

export const XX_MAP_AMENDMENT: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    localOptions: {
      ...XX_PACK.manifest.localOptions,
      options: [...XX_PACK.manifest.localOptions.options, ...XX_MA_OPTIONS],
    },
    boardTypes: [...XX_PACK.manifest.boardTypes, XX_COUNCIL_TYPE],
    classifications: [...XX_OPTIONAL_HEARING.manifest.classifications, XX_MA_CLASSIFICATION],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }], appealRoutes: XX_MA_ROUTES },
})
