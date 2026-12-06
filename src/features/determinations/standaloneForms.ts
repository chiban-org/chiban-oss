import type { Db } from '@/db/client'
import { hasFullRecordAccess } from '@/features/access/roles'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import {
  applicableDeterminationKeys,
  applicationScope,
  type DeterminationScope,
} from '@/features/determinations/applicable'
import { type DeterminationView, determinationViewsFor } from '@/features/determinations/panelView'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import { hasReceiptNotices } from '@/features/notices/requirementsFor'
import { mayManageAbutters } from '@/features/rosters/manage'

export interface StandaloneDeterminations {
  applicationId: string
  canDetermine: boolean
  determinations: DeterminationView[]
}

export function standaloneDeterminationKeys(scope: DeterminationScope): string[] {
  const { classification } = scope
  const receipt = hasReceiptNotices(classification)
    ? applicableDeterminationKeys(scope, 'on_receipt')
    : []
  const onBoardPanel = new Set(
    classification.boardKind === null
      ? []
      : [...applicableDeterminationKeys(scope, 'before_hearing'), ...receipt],
  )
  return applicableDeterminationKeys(scope).filter((key) => !onBoardPanel.has(key))
}

export async function loadStandaloneDeterminations(
  db: Db,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<StandaloneDeterminations | null> {
  signal.throwIfAborted()
  if (!hasFullRecordAccess(actor)) return null
  const app = await loadApplicationContext(db, applicationId, signal)
  const scope = app === null ? undefined : applicationScope(app.typeBody)
  if (app === null || scope === undefined) return null
  const keys = standaloneDeterminationKeys(scope)
  if (keys.length === 0) return null
  const canDetermine =
    !isTerminalCategory(app.stateCategory) && (await mayManageAbutters(db, actor.userId, signal))
  return {
    applicationId,
    canDetermine,
    determinations: await determinationViewsFor(db, applicationId, keys, signal),
  }
}
