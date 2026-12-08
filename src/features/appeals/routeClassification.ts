import type { DbOrTx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { activePack } from '@/features/packs/registry'
import type { AppealRoute } from '@/features/packs/schema'
import { routeFromNode } from '@/features/packs/schema/appealRoutes'

export function routeServesClassification(
  route: AppealRoute,
  classification: string | null | undefined,
): boolean {
  if (classification === null || classification === undefined) return true
  return !(route.excludedClassifications ?? []).includes(classification)
}

export interface ServedParent {
  classification: string | null
  lifecycleKey: string | null
  findingKinds: readonly string[] | null
}

function servesLifecycle(route: AppealRoute, lifecycleKey: string | null): boolean {
  if (route.parentLifecycles === undefined) return true
  return lifecycleKey !== null && route.parentLifecycles.includes(lifecycleKey)
}

function coversFindings(route: AppealRoute, kinds: readonly string[] | null): boolean {
  const covered: readonly string[] | undefined = route.findingKinds
  if (covered === undefined) return true
  return kinds !== null && kinds.length > 0 && kinds.every((k) => covered.includes(k))
}

export function routeServesParent(route: AppealRoute, parent: ServedParent): boolean {
  return (
    routeServesClassification(route, parent.classification) &&
    servesLifecycle(route, parent.lifecycleKey) &&
    coversFindings(route, parent.findingKinds)
  )
}

export function routesForParent(
  routes: readonly AppealRoute[],
  parent: ServedParent,
): AppealRoute[] {
  const serving = routes.filter((r) => routeServesParent(r, parent))
  const byFindings = serving.filter((r) => r.findingKinds !== undefined)
  return byFindings.length > 0 ? byFindings : serving
}

export function routesServing(
  routes: readonly AppealRoute[],
  classification: string | null | undefined,
): AppealRoute[] {
  return routes.filter((r) => routeServesClassification(r, classification))
}

function usesClassification(routes: readonly AppealRoute[]): boolean {
  return routes.some((r) => (r.excludedClassifications ?? []).length > 0)
}

export async function classificationForRoutes(
  db: DbOrTx,
  node: { applicationId: string | null },
  routes: readonly AppealRoute[],
  signal: AbortSignal,
): Promise<string | null> {
  if (node.applicationId === null || !usesClassification(routes)) return null
  const context = await loadApplicationContext(db, node.applicationId, signal)
  return context?.typeBody.classification ?? null
}

export function boardAppealExcludes(classification: string | null | undefined): boolean {
  const routes = activePack().appealRoutes.filter(
    (r) => routeFromNode(r) === 'administrative_decision' && r.node === 'board_appeal',
  )
  return routes.length > 0 && routesServing(routes, classification).length === 0
}
