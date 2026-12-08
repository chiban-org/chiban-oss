import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { GraphNode } from '@/components/appeals/AppealGraph'
import type { Db } from '@/db/client'
import { appealNodes, applications } from '@/db/schema'
import { applicationVisibleTo } from '@/features/access/predicates'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { packWaitsForFinalApproval } from '@/features/appeals/projectFinality'
import { boardAppealExcludes, routesServing } from '@/features/appeals/routeClassification'
import { decisionClassFact } from '@/features/appeals/routes'
import { mostSpecificRoute, routeFacts } from '@/features/appeals/routeWindow'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { hasWindowLength, resolvedLength } from '@/features/clocks/resolvedLength'
import { computeRuleDue } from '@/features/clocks/ruleEngine'
import { toGraphNodes } from '@/features/decisions/decisionView'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import type { ClockRule } from '@/features/packs/schema'
import { routeFromNode } from '@/features/packs/schema/appealRoutes'
import { functionBoardShort } from '@/features/packs/vocabulary'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

type NodeRow = typeof appealNodes.$inferSelect

export interface AdministrativeAppealLine {
  applicationId: string
  applicationNumber: string
  typeLabel: string
  decidedOnText: string
  statusText: string
  appealId: string | null
}

export interface ApplicationAppeals {
  applicationId: string
  applicationNumber: string
  typeLabel: string
  graph: GraphNode[]
  nodeChoices: { id: string; label: string }[]
  offerFinalApproval: boolean
  boardAppealOffered: boolean
}

type WindowEnds = (
  decision: NodeRow,
  classification: string | null | undefined,
) => Promise<CivilDate | null>

async function applicableWindowKey(
  db: Db,
  decision: NodeRow,
  classification: string | null | undefined,
): Promise<string | null> {
  const routes = routesServing(
    activePack().appealRoutes.filter(
      (r) => routeFromNode(r) === 'administrative_decision' && r.node === 'board_appeal',
    ),
    classification,
  )
  const route = mostSpecificRoute(routes, {
    ...routeFacts(decision, false, null, null),
    ...(await decisionClassFact(db, decision.caseTransitionId, routes)),
  })
  return route?.windowRuleKey ?? null
}

async function appealWindowEnds(db: Db, signal: AbortSignal): Promise<WindowEnds> {
  const calendar = await loadTownCalendar(db, signal)
  const lengths = new Map<string, Awaited<ReturnType<typeof resolvedLength>>>()
  const lengthOf = async (rule: ClockRule, applicationId: string | null) => {
    const cacheKey = `${rule.key}:${applicationId ?? ''}`
    const known = lengths.get(cacheKey)
    if (known !== undefined) return known
    const resolved = await resolvedLength(db, rule, signal, applicationId ?? undefined)
    lengths.set(cacheKey, resolved)
    return resolved
  }
  return async (decision, classification) => {
    const key = await applicableWindowKey(db, decision, classification)
    if (key === null) return null
    const rule = ruleByKey(loadPack(), key)
    if (rule.kind !== 'clock') return null
    const decidedOn = decision.occurredOn as CivilDate
    if (!hasWindowLength(rule)) return decidedOn
    const length = await lengthOf(rule, decision.applicationId)
    return computeRuleDue(rule, length, decidedOn, calendar).due
  }
}

export function appealStatusText(
  decision: NodeRow,
  appeal: NodeRow | undefined,
  today: CivilDate,
  ends: CivilDate | null = null,
): string {
  if (appeal !== undefined)
    return `Appealed to the ${functionBoardShort('appeals')} on ${formatCivilDate(appeal.occurredOn)}`
  if (ends === null) return 'Not appealed.'
  return ends < today
    ? `Not appealed. The appeal window ended ${formatCivilDate(ends)}.`
    : `Not appealed. The appeal window ends ${formatCivilDate(ends)}.`
}

export async function loadAdministrativeAppeals(
  db: Db,
  actor: Actor,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<AdministrativeAppealLine[] | null> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return null
  const decisions = await db
    .select({ node: appealNodes, number: applications.number })
    .from(appealNodes)
    .innerJoin(applications, eq(applications.id, appealNodes.applicationId))
    .where(and(eq(appealNodes.kind, 'administrative_decision'), applicationVisibleTo(actor)))
    .orderBy(desc(appealNodes.occurredOn), desc(appealNodes.createdAt))
  const ids = decisions.map((d) => d.node.id)
  const appeals =
    ids.length === 0
      ? []
      : await db
          .select()
          .from(appealNodes)
          .where(and(inArray(appealNodes.parentId, ids), eq(appealNodes.kind, 'board_appeal')))
  const today = await townToday(db, now, signal)
  const lines: AdministrativeAppealLine[] = []
  const endsFor = await appealWindowEnds(db, signal)
  for (const { node, number } of decisions) {
    const app = await loadApplicationContext(db, node.applicationId ?? '', signal)
    const appeal = appeals.find((a) => a.parentId === node.id)
    lines.push({
      applicationId: node.applicationId ?? '',
      applicationNumber: number,
      typeLabel: app?.typeBody.label ?? '',
      decidedOnText: formatCivilDate(node.occurredOn),
      statusText: appealStatusText(
        node,
        appeal,
        today,
        appeal === undefined ? await endsFor(node, app?.typeBody.classification) : null,
      ),
      appealId: appeal?.appealId ?? null,
    })
  }
  return lines
}

export async function loadApplicationAppeals(
  db: Db,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<ApplicationAppeals | null> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return null
  const [visible] = await db
    .select({ id: applications.id })
    .from(applications)
    .where(and(eq(applications.id, applicationId), applicationVisibleTo(actor)))
  if (visible === undefined) return null
  const app = await loadApplicationContext(db, applicationId, signal)
  if (app === null) return null
  const nodes = await loadGraphNodeRows(db, applicationId)
  const graph = await toGraphNodes(db, nodes, signal)
  return {
    applicationId,
    applicationNumber: app.number,
    typeLabel: app.typeBody.label,
    graph,
    nodeChoices: graph.map((n) => ({ id: n.nodeId, label: `${n.kindLabel}, ${n.dateText}` })),
    offerFinalApproval: packWaitsForFinalApproval(),
    boardAppealOffered: !boardAppealExcludes(app.typeBody.classification),
  }
}
