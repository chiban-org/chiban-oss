import type { Capability } from '@/constants/capabilities'
import type { DbOrTx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { caseVisibility } from '@/features/lifecycle/panel/viewableCasePanel'

const APPLICATION_MANAGE: Capability = 'application.manage'

export const MANAGER_CAPABILITY: Record<CaseKind, Capability> = {
  application: APPLICATION_MANAGE,
  appeal: APPLICATION_MANAGE,
  project_case: APPLICATION_MANAGE,
  town_case: APPLICATION_MANAGE,
  inspection: APPLICATION_MANAGE,
  enforcement_case: 'enforcement.manage',
  enforcement_order: 'enforcement.manage',
  citation: 'enforcement.manage',
  records_request: 'rtk.manage',
  recorded_instrument: 'enforcement.manage',
}

export async function managesCase(
  db: DbOrTx,
  actor: Actor,
  owner: CaseRef,
  signal: AbortSignal,
): Promise<boolean> {
  if (!(await hasCapability(db, actor.userId, MANAGER_CAPABILITY[owner.kind], signal))) {
    return false
  }
  return (await caseVisibility(db, owner, actor, signal)) === 'visible'
}
