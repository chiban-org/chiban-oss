import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { TownFactValues } from '@/features/lifecycle/choose/lifecycleFor'
import { lifecycleForClassification } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import { issuesDirectlyOn, switchDefaultsOf } from '@/features/workflow/lifecycleSwitches'

export function issuesAtCounter(body: ApplicationTypeBody, facts: TownFactValues): boolean {
  const pack = loadPack()
  const lifecycle =
    body.classification === undefined
      ? null
      : lifecycleForClassification(pack, body.classification, facts)
  return issuesDirectlyOn(body.workflow.switches, lifecycle, switchDefaultsOf(pack))
}
