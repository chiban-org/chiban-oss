import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { lifecycleForClassification, pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema'
import { issuesDirectlyOn, switchDefaultsOf } from './lifecycleSwitches'

export interface DirectIssueCase {
  typeBody: ApplicationTypeBody
  lifecycleKey: string | null
  lifecycleVersion: number | null
}

function caseLifecycle(app: DirectIssueCase, pack: Pack): Lifecycle | null {
  if (app.lifecycleKey !== null && app.lifecycleVersion !== null) {
    return pinnedLifecycle(pack, app.lifecycleKey, app.lifecycleVersion)
  }
  const classification = app.typeBody.classification
  return classification === undefined ? null : lifecycleForClassification(pack, classification)
}

export function caseIssuesDirectly(app: DirectIssueCase, pack: Pack = loadPack()): boolean {
  return issuesDirectlyOn(
    app.typeBody.workflow.switches,
    caseLifecycle(app, pack),
    switchDefaultsOf(pack),
  )
}
