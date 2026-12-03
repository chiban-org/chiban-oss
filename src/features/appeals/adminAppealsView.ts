import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { GraphNode } from '@/components/appeals/AppealGraph'
import type { Db } from '@/db/client'
import { appealNodes, applications } from '@/db/schema'
import { applicationVisibleTo } from '@/features/access/predicates'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { packWaitsForFinalApproval } from '@/features/appeals/projectFinality'
import { boardAppealExcludes } from '@/features/appeals/routeClassification'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { hasWindowLength, resolvedLength } from '@/features/clocks/resolvedLength'
import { computeRuleDue } from '@/features/clocks/ruleEngine'
import { toGraphNodes } from '@/features/decisions/decisionView'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'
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
}

type WindowEnds = (decidedOn: CivilDate) => CivilDate | null

async function appealWindowEnds(db: Db, signal: AbortSignal): Promise<WindowEnds> {
  const key = packRoles().rules.adminAppealToBoard
  if (key === null) return () => null
  const rule = ruleByKey(loadPack(), key)
  if (rule.kind !== 'clock' || !hasWindowLength(rule)) return (decidedOn) => decidedOn
  const length = await resolvedLength(db, rule, signal)
  const calendar = await loadTownCalendar(db, signal)
  return (decidedOn) => computeRuleDue(rule, length, decidedOn, calendar).due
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
        appeal === undefined && !boardAppealExcludes(app?.typeBody.classification)
          ? endsFor(node.occurredOn as CivilDate)
          : null,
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
  }
}
