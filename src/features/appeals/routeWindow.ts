import { and, desc, eq, ne } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { type appealNodes, clocks } from '@/db/schema'
import {
  applicationProjectFinality,
  isApprovingOutcome,
  type ProjectFinality,
  ruleWaitsForFinalApproval,
} from '@/features/appeals/projectFinality'

import { nodeRouteParent, routesWriting } from '@/features/appeals/routes'
import { windowAnchor } from '@/features/appeals/windowAnchor'
import { WAITING_START_EVENTS } from '@/features/appeals/windowStart'
import { requireDue } from '@/features/clocks/clockDue'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { hasWindowLength, resolvedLength } from '@/features/clocks/resolvedLength'
import { computeRuleDue } from '@/features/clocks/ruleEngine'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import type { AppealNodeKind, AppealRoute } from '@/features/packs/schema'
import { routeFromNode } from '@/features/packs/schema/appealRoutes'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export { mostSpecificRoute, type RouteFacts, routeFacts } from '@/features/appeals/routes'

type NodeRow = typeof appealNodes.$inferSelect

export function windowRoutesFrom(node: NodeRow): AppealRoute[] {
  return activePack().appealRoutes.filter(
    (r) => routeFromNode(r) === node.kind && r.windowRuleKey !== null,
  )
}

function dependsOnFinality(routes: AppealRoute[]): boolean {
  return routes.some(
    (r) =>
      r.when?.finalReviewBoard !== undefined ||
      (r.windowRuleKey !== null && ruleWaitsForFinalApproval(r.windowRuleKey)),
  )
}

export async function finalityForRoutes(
  db: DbOrTx,
  parent: NodeRow,
  routes: AppealRoute[],
  signal: AbortSignal,
): Promise<ProjectFinality | null> {
  if (parent.applicationId === null || !dependsOnFinality(routes)) return null
  return await applicationProjectFinality(db, parent.applicationId, signal)
}

export async function finalityForRoute(
  db: DbOrTx,
  parent: NodeRow,
  kind: AppealNodeKind,
  signal: AbortSignal,
): Promise<ProjectFinality | null> {
  const routes = routesWriting(await nodeRouteParent(db, parent), kind)
  return await finalityForRoutes(db, parent, routes, signal)
}

export function waitsForFinality(
  parent: NodeRow,
  input: { kind: AppealNodeKind; occurredOn: CivilDate },
  route: AppealRoute,
  finality: ProjectFinality | null,
): boolean {
  const afterFinal =
    input.kind === 'court_petition' &&
    parent.applicationId !== null &&
    isApprovingOutcome(parent.outcome) &&
    route.windowRuleKey !== null &&
    ruleWaitsForFinalApproval(route.windowRuleKey)
  if (!afterFinal) return false
  return finality === null || compareCivil(input.occurredOn, finality.finalOn) < 0
}

export interface WindowClock {
  ruleKey: string
  startEvent: string
  startDate: string
  currentDue: string | null
}

function laterStartEvent(ruleKey: string): string | null {
  const rule = loadPack().rules.find((r) => r.kind === 'clock' && r.key === ruleKey)
  return rule?.kind === 'clock' && WAITING_START_EVENTS.includes(rule.startEvent)
    ? rule.startEvent
    : null
}

export function clockedWindowDue(
  windowClocks: readonly WindowClock[],
  parent: NodeRow,
  ruleKey: string,
): CivilDate | null {
  const later = laterStartEvent(ruleKey)
  const clock = windowClocks.find(
    (c) =>
      c.ruleKey === ruleKey &&
      (later === null ? c.startDate === parent.occurredOn : c.startEvent === later),
  )
  return clock === undefined ? null : requireDue(clock)
}

export async function ruleWindowDue(
  db: DbOrTx,
  anchor: NodeRow,
  window: { ruleKey: string; finality: ProjectFinality | null; calendar: TownCalendar },
  signal: AbortSignal,
): Promise<CivilDate> {
  const { ruleKey, finality, calendar } = window
  const rule = ruleByKey(loadPack(), ruleKey)
  const startOn =
    ruleWaitsForFinalApproval(ruleKey) && finality !== null
      ? finality.finalOn
      : (anchor.occurredOn as CivilDate)
  if (rule.kind !== 'clock' || !hasWindowLength(rule)) return anchor.occurredOn as CivilDate
  const length = await resolvedLength(db, rule, signal, anchor.applicationId ?? undefined)
  return computeRuleDue(rule, length, startOn, calendar).due
}

async function startedClockDue(
  tx: DbOrTx,
  applicationId: string,
  ruleKey: string,
  started: ReturnType<typeof eq>,
): Promise<CivilDate | null> {
  const [clock] = await tx
    .select({ currentDue: clocks.currentDue })
    .from(clocks)
    .where(
      and(
        clocksOfApplication(applicationId),
        eq(clocks.ruleKey, ruleKey),
        started,
        ne(clocks.status, 'superseded'),
      ),
    )
    .orderBy(desc(clocks.createdAt))
    .limit(1)
  return clock === undefined ? null : requireDue(clock)
}

export async function windowDue(
  tx: DbOrTx,
  parent: NodeRow,
  window: { applicationId: string | null; ruleKey: string; finality: ProjectFinality | null },
  signal: AbortSignal,
): Promise<CivilDate> {
  const { applicationId, ruleKey, finality } = window
  const anchor = await windowAnchor(tx, parent, ruleKey)
  if (applicationId !== null) {
    const later = laterStartEvent(ruleKey)
    const started =
      later === null ? eq(clocks.startDate, anchor.occurredOn) : eq(clocks.startEvent, later)
    const due = await startedClockDue(tx, applicationId, ruleKey, started)
    if (due !== null) return due
  }
  const calendar = await loadTownCalendar(tx, signal)
  return await ruleWindowDue(tx, anchor, { ruleKey, finality, calendar }, signal)
}
