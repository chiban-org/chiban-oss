import type { LocalOptionsDeclaration } from '@/features/packs/schema'
import { KY_CITATION_OPTIONS } from './citationOptions'
import { KY_MA_OPTIONS } from './mapAmendmentOptions'
import { KY_STATUTE_IDS, krs } from './urls'

export const KY_LOCAL_OPTIONS: LocalOptionsDeclaration = {
  options: [
    {
      kind: 'on_off',
      key: 'single_family_permits',
      label: 'The city or county issues single-family dwelling permits by ordinance',
      citation: { label: 'KRS 198B.060(1), (8)', url: krs(KY_STATUTE_IDS.krs198B060) },
      default: false,
      gates: { classifications: ['ky.bp_single_family'], provisionKinds: [] },
    },
    ...KY_MA_OPTIONS,
    ...KY_CITATION_OPTIONS,
  ],
  townFacts: [],
  constraints: [],
}
