import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { type appealNodes, caseTransitions } from '@/db/schema'
import { isApprovingOutcome, type ProjectFinality } from '@/features/appeals/projectFinality'
import {
  classificationForRoutes,
  routeServesClassification,
} from '@/features/appeals/routeClassification'
import { significanceForRoutes } from '@/features/appeals/routeSignificance'
import { originalDecision } from '@/features/appeals/windowAnchor'
import { decisionClassOfMove } from '@/features/lifecycle/facts/vocabulary/decisionClass'
import type { DecisionClass } from '@/features/lifecycle/vocabulary/caseFacts/decisionClasses'
import { activePack } from '@/features/packs/registry'
import type { AppealNodeKind, AppealRoute } from '@/features/packs/schema'
import type { BoardKind } from '@/features/packs/schema/boards'
import { err, ok, type Result } from '@/types/result'

type NodeRow = typeof appealNodes.$inferSelect

export interface RouteFacts {
  outcome: 'granted' | 'denied' | null
  linkedComponent: boolean
  finalReviewBoard: BoardKind | null
  significant: boolean | null
  originalOutcome?: 'granted' | 'denied' | null
  decisionClass?: DecisionClass | null
}

export type RouteParent =
  | { node: AppealNodeKind; moveKey: string | null; classification: string | null }
  | { overdueClock: string; classification: string | null }

export const NO_FACTS: RouteFacts = {
  outcome: null,
  linkedComponent: false,
  finalReviewBoard: null,
  significant: null,
}

function routeSpecificity(when: AppealRoute['when']): number {
  if (when === undefined) return 0
  return (
    (when.outcome === undefined ? 0 : 1) +
    (when.linkedComponent === undefined ? 0 : 1) +
    (when.finalReviewBoard === undefined ? 0 : 1) +
    (when.significant === undefined ? 0 : 1) +
    (when.originalOutcome === undefined ? 0 : 1) +
    (when.decisionClass === undefined ? 0 : 1)
  )
}

function classListed(listed: readonly DecisionClass[], found: DecisionClass | null | undefined) {
  return found !== undefined && found !== null && listed.includes(found)
}

function routeApplies(when: NonNullable<AppealRoute['when']>, facts: RouteFacts): boolean {
  if (when.outcome !== undefined && when.outcome !== facts.outcome) return false
  if (when.finalReviewBoard !== undefined && when.finalReviewBoard !== facts.finalReviewBoard)
    return false
  if (when.significant !== undefined && when.significant !== facts.significant) return false
  if (when.originalOutcome !== undefined && when.originalOutcome !== facts.originalOutcome)
    return false
  if (when.decisionClass !== undefined && !classListed(when.decisionClass, facts.decisionClass))
    return false
  return when.linkedComponent === undefined || when.linkedComponent === facts.linkedComponent
}

function fromNode(route: AppealRoute): boolean {
  return 'node' in route.from
}

function startsFrom(route: AppealRoute, parent: RouteParent): boolean {
  const from = route.from
  if ('overdueClock' in parent)
    return 'overdueClock' in from && from.overdueClock === parent.overdueClock
  if ('node' in from) return from.node === parent.node
  if ('transitions' in from)
    return parent.moveKey !== null && from.transitions.includes(parent.moveKey)
  return false
}

export function routesFrom(
  pack: { appealRoutes: readonly AppealRoute[] },
  parent: RouteParent,
): AppealRoute[] {
  return pack.appealRoutes.filter(
    (r) => startsFrom(r, parent) && routeServesClassification(r, parent.classification),
  )
}

export function mostSpecificRoute(
  routes: AppealRoute[],
  facts: RouteFacts,
): AppealRoute | undefined {
  return routes
    .filter((r) => r.when === undefined || routeApplies(r.when, facts))
    .sort(
      (a, b) =>
        routeSpecificity(b.when) - routeSpecificity(a.when) ||
        Number(fromNode(a)) - Number(fromNode(b)),
    )[0]
}

export function selectRoute(
  pack: { appealRoutes: readonly AppealRoute[] },
  parent: RouteParent,
  facts: RouteFacts,
): Result<AppealRoute, 'route_not_allowed'> {
  const hit = mostSpecificRoute(routesFrom(pack, parent), facts)
  return hit === undefined ? err('route_not_allowed') : ok(hit)
}

const DECISION_PARENTS: readonly AppealNodeKind[] = [
  'appeals_decision',
  'planning_decision',
  'legislative_decision',
  'administrative_decision',
]

function outcomeFact(parent: NodeRow): RouteFacts['outcome'] {
  if (parent.kind === 'rehearing_outcome')
    return parent.outcome === 'granted' ? 'granted' : 'denied'
  if (!DECISION_PARENTS.includes(parent.kind)) return null
  if (isApprovingOutcome(parent.outcome)) return 'granted'
  return parent.outcome === 'denied' ? 'denied' : null
}

export function usesOriginalOutcome(routes: readonly AppealRoute[]): boolean {
  return routes.some((r) => r.when?.originalOutcome !== undefined)
}

export async function originalOutcomeFact(
  db: DbOrTx,
  node: NodeRow,
  routes: readonly AppealRoute[],
): Promise<Pick<RouteFacts, 'originalOutcome'>> {
  if (!usesOriginalOutcome(routes)) return {}
  const original = await originalDecision(db, node)
  return { originalOutcome: original === null ? null : outcomeFact(original) }
}

export function usesDecisionClass(routes: readonly AppealRoute[]): boolean {
  return routes.some((r) => r.when?.decisionClass !== undefined)
}

export async function decisionClassFact(
  db: DbOrTx,
  transitionId: string | null,
  routes: readonly AppealRoute[],
): Promise<Pick<RouteFacts, 'decisionClass'>> {
  if (!usesDecisionClass(routes)) return {}
  return { decisionClass: await decisionClassOfMove(db, transitionId) }
}

export function routeFacts(
  parent: NodeRow,
  linkedComponent: boolean | undefined,
  finality: ProjectFinality | null,
  significant: boolean | null,
): RouteFacts {
  const linkedByNode = parent.kind === 'rehearing_outcome' || parent.kind === 'appeals_decision'
  return {
    outcome: outcomeFact(parent),
    linkedComponent: linkedByNode ? parent.linkedPlanningNodeId !== null : linkedComponent === true,
    finalReviewBoard: finality?.finalReviewBoard ?? null,
    significant,
  }
}

export async function moveKeyOf(db: DbOrTx, transitionId: string | null): Promise<string | null> {
  if (transitionId === null) return null
  const [move] = await db
    .select({ key: caseTransitions.transitionKey })
    .from(caseTransitions)
    .where(eq(caseTransitions.id, transitionId))
  return move?.key ?? null
}

export async function nodeRouteParent(db: DbOrTx, node: NodeRow): Promise<RouteParent> {
  return {
    node: node.kind,
    moveKey: await moveKeyOf(db, node.caseTransitionId),
    classification: null,
  }
}

export function routesWriting(parent: RouteParent, node: AppealNodeKind): AppealRoute[] {
  return routesFrom(activePack(), parent).filter((r) => !fromNode(r) || r.node === node)
}

export interface RouteChoice {
  node: AppealNodeKind
  row: NodeRow | null
  linkedComponent?: boolean
  finality: ProjectFinality | null
}

export async function factsFor(
  db: DbOrTx,
  routes: AppealRoute[],
  input: RouteChoice,
  signal: AbortSignal,
) {
  const row = input.row
  if (row === null) return NO_FACTS
  const significant = await significanceForRoutes(db, row, routes, signal)
  return {
    ...routeFacts(row, input.linkedComponent, input.finality, significant),
    ...(await originalOutcomeFact(db, row, routes)),
    ...(await decisionClassFact(db, row.caseTransitionId, routes)),
  }
}

export async function chooseRoute(
  db: DbOrTx,
  parent: RouteParent,
  input: RouteChoice,
  signal: AbortSignal,
): Promise<Result<AppealRoute, 'route_not_allowed'>> {
  const candidates = routesWriting(parent, input.node)
  const classification =
    parent.classification ??
    (input.row === null ? null : await classificationForRoutes(db, input.row, candidates, signal))
  const routes = candidates.filter((r) => routeServesClassification(r, classification))
  const hit = mostSpecificRoute(routes, await factsFor(db, routes, input, signal))
  return hit === undefined ? err('route_not_allowed') : ok(hit)
}
