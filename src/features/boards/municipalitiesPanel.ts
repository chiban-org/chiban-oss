import type { Db } from '@/db/client'
import { hasFullRecordAccess } from '@/features/access/roles'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import {
  loadMunicipalityChoices,
  type MunicipalityChoices,
} from '@/features/boards/municipalityChoices'
import { applicationScope } from '@/features/determinations/applicable'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import { hasReceiptNotices } from '@/features/notices/requirementsFor'
import type { ProceedingClassification } from '@/features/packs/schema'
import { mayManageAbutters } from '@/features/rosters/manage'

export interface MunicipalitiesPanel {
  applicationId: string
  canManage: boolean
  municipalities: MunicipalityChoices
}

export function needsStandaloneMunicipalities(classification: ProceedingClassification): boolean {
  const spec = classification.abutters
  if (spec === null || hasReceiptNotices(classification)) return false
  return [...spec.roles, ...spec.conditionalRoles.map((c) => c.role)].includes(
    'municipal_reviewing_authority',
  )
}

export async function loadMunicipalitiesPanel(
  db: Db,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<MunicipalitiesPanel | null> {
  signal.throwIfAborted()
  if (!hasFullRecordAccess(actor)) return null
  const app = await loadApplicationContext(db, applicationId, signal)
  const scope = app === null ? undefined : applicationScope(app.typeBody)
  if (app === null || scope === undefined) return null
  if (!needsStandaloneMunicipalities(scope.classification)) return null
  return {
    applicationId,
    canManage:
      !isTerminalCategory(app.stateCategory) && (await mayManageAbutters(db, actor.userId, signal)),
    municipalities: await loadMunicipalityChoices(db, applicationId, signal),
  }
}
