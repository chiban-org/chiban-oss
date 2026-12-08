import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import type { AppealRoute } from '@/features/packs/schema'
import type { NodeRow } from './challengeNodes'
import type { LockedParent } from './openParent'
import { classificationForRoutes, routeServesClassification } from './routeClassification'
import { decisionClassFact, factsFor, mostSpecificRoute, NO_FACTS } from './routes'
import { finalityForRoutes } from './routeWindow'

interface Opening {
  linkedComponent: boolean
  signal: AbortSignal
}

async function factsOfNode(db: DbOrTx, route: AppealRoute, node: NodeRow, opening: Opening) {
  const { linkedComponent, signal } = opening
  const finality = await finalityForRoutes(db, node, [route], signal)
  return await factsFor(
    db,
    [route],
    { node: node.kind, row: node, linkedComponent, finality },
    signal,
  )
}

async function servesParentLifecycle(
  db: DbOrTx,
  route: AppealRoute,
  ref: CaseRef,
): Promise<boolean> {
  const named = route.parentLifecycles
  if (named === undefined) return true
  const lifecycleKey = (await loadCaseRow(db, ref))?.lifecycleKey ?? null
  return lifecycleKey !== null && named.includes(lifecycleKey)
}

export async function routeAdmitsParent(
  db: DbOrTx,
  route: AppealRoute,
  parent: Pick<LockedParent, 'case' | 'node'> & Partial<Pick<LockedParent, 'targetTransitionId'>>,
  opening: Opening,
): Promise<boolean> {
  const { signal } = opening
  const applicationId =
    parent.node?.applicationId ?? (parent.case.kind === 'application' ? parent.case.id : null)
  const classification = await classificationForRoutes(db, { applicationId }, [route], signal)
  if (!routeServesClassification(route, classification)) return false
  if (!(await servesParentLifecycle(db, route, parent.case))) return false
  if (route.when === undefined) return true
  const facts =
    parent.node === null
      ? {
          ...NO_FACTS,
          ...(await decisionClassFact(db, parent.targetTransitionId ?? null, [route])),
        }
      : await factsOfNode(db, route, parent.node, opening)
  return mostSpecificRoute([route], facts) !== undefined
}
