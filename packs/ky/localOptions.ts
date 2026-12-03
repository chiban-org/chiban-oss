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
    {
      kind: 'on_off',
      key: 'expanded_plan_review',
      label: 'The town has a written plan review agreement with the state',
      help: 'Turn this on when the city or county has a written agreement with the Department of Housing, Buildings and Construction to review plans the state would otherwise review. The State plan review answer for local review under that agreement is for towns with this switch on.',
      citation: { label: 'KRS 198B.060(2)(c), (5)', url: krs(KY_STATUTE_IDS.krs198B060) },
      default: false,
      gates: { classifications: [], provisionKinds: [] },
    },
    ...KY_MA_OPTIONS,
    ...KY_CITATION_OPTIONS,
  ],
  townFacts: [],
  constraints: [],
}
