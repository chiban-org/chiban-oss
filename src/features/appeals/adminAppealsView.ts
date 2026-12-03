import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { GraphNode } from '@/components/appeals/AppealGraph'
import type { Db } from '@/db/client'
import { appealNodes, applications } from '@/db/schema'
import { applicationVisibleTo } from '@/features/access/predicates'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { packWaitsForFinalApproval } from '@/features/appeals/projectFinality'
import { boardAppealExcludes, routesServing } from '@/features/appeals/routeClassification'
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

type WindowEnds = (decision: NodeRow, classification: string | null | undefined) => CivilDate | null

function applicableWindowKey(
  decision: NodeRow,
  classification: string | null | undefined,
): string | null {
  const routes = activePack().appealRoutes.filter(
    (r) => r.from === 'administrative_decision' && r.to === 'board_appeal',
  )
  const route = mostSpecificRoute(
    routesServing(routes, classification),
    routeFacts(decision, false, null, null),
  )
  return route?.windowRuleKey ?? null
}

async function appealWindowEnds(db: Db, signal: AbortSignal): Promise<WindowEnds> {
  const calendar = await loadTownCalendar(db, signal)
  const lengths = new Map<string, Awaited<ReturnType<typeof resolvedLength>>>()
  const lengthOf = async (rule: ClockRule) => {
    const known = lengths.get(rule.key)
    if (known !== undefined) return known
    const resolved = await resolvedLength(db, rule, signal)
    lengths.set(rule.key, resolved)
    return resolved
  }
  const windows = new Map<string, (decidedOn: CivilDate) => CivilDate>()
  for (const route of activePack().appealRoutes) {
    if (route.windowRuleKey === null || windows.has(route.windowRuleKey)) continue
    const rule = ruleByKey(loadPack(), route.windowRuleKey)
    if (rule.kind !== 'clock') continue
    if (!hasWindowLength(rule)) {
      windows.set(rule.key, (decidedOn) => decidedOn)
      continue
    }
    const length = await lengthOf(rule)
    windows.set(rule.key, (decidedOn) => computeRuleDue(rule, length, decidedOn, calendar).due)
  }
  return (decision, classification) => {
    const key = applicableWindowKey(decision, classification)
    return key === null ? null : (windows.get(key)?.(decision.occurredOn as CivilDate) ?? null)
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
        appeal === undefined ? endsFor(node, app?.typeBody.classification) : null,
      ),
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
