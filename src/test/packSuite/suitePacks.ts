import { KY_SCENARIOS } from '@packs/ky/scenarios'
import { ME_SCENARIOS } from '@packs/me/scenarios'
import { NH_SCENARIOS } from '@packs/nh/scenarios'
import { packById } from '@/features/packs/registry'
import type { PackScenarios, StatePack } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { XX_CITATION_SCENARIOS } from '@/test/packs/xx/citationScenarios'
import { XX_OPERATION_OF_LAW_LIFECYCLES } from '@/test/packs/xx/operationOfLawLifecycles'
import { XX_OPERATION_OF_LAW_SCENARIOS } from '@/test/packs/xx/operationOfLawScenarios'
import { XX_SCENARIOS } from '@/test/packs/xx/scenarios'

export interface SuitePack {
  readonly id: string
  readonly pack: StatePack
  readonly scenarios: PackScenarios
}

export const SUITE_PACKS: readonly SuitePack[] = [
  { id: 'nh', pack: packById('nh'), scenarios: NH_SCENARIOS },
  { id: 'me', pack: packById('me'), scenarios: ME_SCENARIOS },
  { id: 'xx', pack: XX_PACK, scenarios: XX_SCENARIOS },
  {
    id: 'xx-operation-of-law',
    pack: XX_OPERATION_OF_LAW_LIFECYCLES,
    scenarios: XX_OPERATION_OF_LAW_SCENARIOS,
  },
  { id: 'xx-citation', pack: XX_CITATION, scenarios: XX_CITATION_SCENARIOS },
  { id: 'ky', pack: packById('ky'), scenarios: KY_SCENARIOS },
]

export function suiteCases(): (readonly [string, SuitePack])[] {
  return SUITE_PACKS.map((suite) => [suite.id, suite] as const)
}
