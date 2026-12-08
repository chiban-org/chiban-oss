import { and, asc, desc, eq } from 'drizzle-orm'
import type { GraphNode } from '@/components/appeals/AppealGraph'
import type { ChecklistItem } from '@/components/notices/NoticeChecklist'
import type { Db, DbOrTx } from '@/db/client'
import { appealNodes, boardDecisions, clocks, documents, noticeSets } from '@/db/schema'
import {
  appealToBoard,
  boardDecision,
  motionForRehearing,
  rehearingDecision,
} from '@/features/appeals/appealWords'
import { type GraphNodeRow, loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { nodeWindow } from '@/features/appeals/nodeWindow'
import {
  applicationProjectFinality,
  isApprovingOutcome,
  packWaitsForFinalApproval,
} from '@/features/appeals/projectFinality'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { requireDue } from '@/features/clocks/clockDue'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { clockRuleIs } from '@/features/clocks/ruleKeyIs'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { OUTCOME_LABELS } from '@/features/decisions/labels'
import { loadRecordingView, type RecordingView } from '@/features/decisions/recordingView'
import { TRANSMITTAL_SUBJECT } from '@/features/decisions/regionalTransmittal'
import { satisfactionOf } from '@/features/determinations/answers'
import { regionalImpactDetermination } from '@/features/determinations/declared'
import { evidenceOf, noticeProofDocumentIds } from '@/features/documents/evidence'
import { channelLabel } from '@/features/notices/channels'
import { type NoticeStatus, noticeStatus } from '@/features/notices/noticeStatus'
import { proofMethodLabel } from '@/features/notices/proofMethods'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'
import { functionBoardShort, legislativeBoardShort } from '@/features/packs/vocabulary'
import { formatCivilDate } from '@/lib/formatDate'

function nodeLabels() {
  return {
    administrative_decision: 'Administrative decision',
    appeals_decision: boardDecision(),
    planning_decision: `${functionBoardShort('planning')} decision`,
    legislative_decision: `${legislativeBoardShort()} decision`,
    board_appeal: appealToBoard(),
    rehearing_motion: motionForRehearing(),
    rehearing_outcome: rehearingDecision(),
    court_petition: 'Court petition',
  } as const
}

function outcomeWords(): Record<string, string> {
  return {
    ...OUTCOME_LABELS,
    granted: 'Granted',
    affirmed: 'Affirmed',
    reversed: 'Reversed',
    remanded: 'Remanded',
    dismissed: 'Dismissed',
  }
}

export interface DecisionView {
  decisionId: string
  applicationId: string
  applicationNumber: string
  typeLabel: string
  outcomeText: string
  votedOn: string
  votedOnText: string
  motion: string
  voteText: string
  findings: string
  conditions: { text: string; precedent: boolean }[]
  reasons: string | null
  documentsGenerated: boolean
  filedText: string | null
  filingDue: FilingDue | null
  minutesChoices: { id: string; label: string }[]
  proofChoices: { id: string; label: string }[]
  recording: RecordingView | null
  regional: boolean
  transmittalStarted: boolean
  transmittal: {
    checklist: ChecklistItem[]
    itemChoices: { id: string; label: string }[]
  } | null
  graph: GraphNode[]
  nodeChoices: { id: string; label: string }[]
  offerFinalApproval: boolean
  recordingPeriod: string | null
  significantText: string | null
  lastApprovalText: string | null
  offerLastApprovalLater: boolean
}

export interface FilingDue {
  text: string
  overdue: boolean
}

async function filingDue(db: Db, applicationId: string, today: string): Promise<FilingDue | null> {
  const [clock] = await db
    .select({ id: clocks.id, currentDue: clocks.currentDue, status: clocks.status })
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), clockRuleIs(packRoles().rules.decisionFiling)))
    .orderBy(desc(clocks.createdAt))
    .limit(1)
  if (clock === undefined) return null
  const overdue =
    clock.status === 'overdue' || (clock.status === 'running' && requireDue(clock) < today)
  return { text: formatCivilDate(requireDue(clock)), overdue }
}

export async function toGraphNodes(
  db: DbOrTx,
  rows: GraphNodeRow[],
  signal: AbortSignal,
  townCalendar?: TownCalendar,
): Promise<GraphNode[]> {
  const labels = nodeLabels()
  const nodes: GraphNode[] = []
  const calendar = townCalendar ?? (await loadTownCalendar(db, signal))
  for (const n of rows) {
    nodes.push({
      nodeId: n.id,
      kindLabel: labels[n.kind],
      dateText: formatCivilDate(n.occurredOn),
      outcomeText: n.outcome === null ? null : (outcomeWords()[n.outcome] ?? null),
      status: n.status,
      untimely: n.untimely,
      parentId: n.parentId,
      window: await nodeWindow(db, n, signal, calendar),
    })
  }
  return nodes
}

export async function checklistFor(
  db: Db,
  setId: string,
  signal: AbortSignal,
): Promise<ChecklistItem[]> {
  return checklistOf(await noticeStatus(db, setId, signal))
}

export function checklistOf(status: NoticeStatus): ChecklistItem[] {
  return status.items.map((i) => ({
    itemId: i.itemId,
    channel: channelLabel(i.channel),
    recipientName: i.recipientName,
    recipientAddress: i.recipientAddress,
    dueOn: formatCivilDate(i.dueOn),
    proof:
      i.proof === null
        ? null
        : {
            method: proofMethodLabel(i.proof.method),
            reference: i.proof.reference,
            effectiveOn: formatCivilDate(i.proof.effectiveOn),
          },
    state: i.state,
  }))
}

const PERIOD_UNITS = {
  days: ['day', 'days'],
  months: ['month', 'months'],
  business_days: ['business day', 'business days'],
  hours: ['hour', 'hours'],
  days_or_business_days: ['day', 'days'],
} as const

function recordingPeriod(): string | null {
  for (const rule of loadPack().rules) {
    if (rule.kind !== 'clock' || rule.consequence.kind !== 'void_unless_recorded') continue
    const length = rule.length
    if (!('value' in length)) return null
    const [one, many] = PERIOD_UNITS[length.unit]
    return `${length.value} ${length.value === 1 ? one : many}`
  }
  return null
}

function blankToNull(value: string | null): string | null {
  const trimmed = value?.trim() ?? ''
  return trimmed === '' ? null : trimmed
}

export async function loadDecisionView(
  db: Db,
  actor: Actor,
  decisionId: string,
  signal: AbortSignal,
  today: string,
): Promise<DecisionView | null> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return null
  const [decision] = await db.select().from(boardDecisions).where(eq(boardDecisions.id, decisionId))
  if (decision === undefined) return null
  const app = await loadApplicationContext(db, decision.applicationId, signal)
  if (app === null) return null
  const docs = await db
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(evidenceOf(decision.applicationId))
    .orderBy(asc(documents.seq))
  const proofDocs = await noticeProofDocumentIds(
    db,
    docs.map((d) => d.id),
  )
  const nodes = await loadGraphNodeRows(db, decision.applicationId)
  const regional = await satisfactionOf(db, decision.applicationId, regionalImpactDetermination())
  const [transmittal] = await db
    .select({ id: noticeSets.id })
    .from(noticeSets)
    .where(
      and(eq(noticeSets.subjectKind, TRANSMITTAL_SUBJECT), eq(noticeSets.subjectId, decisionId)),
    )
  const graph = await toGraphNodes(db, nodes, signal)
  const waits = packWaitsForFinalApproval()
  const finality = waits ? await applicationProjectFinality(db, app.id, signal) : null
  const transmittalItems =
    transmittal === undefined ? null : await checklistFor(db, transmittal.id, signal)
  return {
    decisionId,
    applicationId: app.id,
    applicationNumber: app.number,
    typeLabel: app.typeBody.label,
    outcomeText: OUTCOME_LABELS[decision.outcome],
    votedOn: decision.votedOn,
    votedOnText: formatCivilDate(decision.votedOn),
    motion: decision.motion,
    voteText: `${decision.votes.for} for, ${decision.votes.against} against, ${decision.votes.abstain} abstaining`,
    findings: decision.findings,
    conditions: decision.conditions.map((c) => ({ text: c.text, precedent: c.precedent })),
    reasons: blankToNull(decision.reasonsForDisapproval),
    documentsGenerated: decision.writtenDecisionDocumentId !== null,
    filedText: decision.filedOn === null ? null : formatCivilDate(decision.filedOn),
    filingDue: await filingDue(db, decision.applicationId, today),
    minutesChoices: docs
      .filter((d) => !proofDocs.has(d.id))
      .map((d) => ({ id: d.id, label: d.title })),
    proofChoices: docs.map((d) => ({ id: d.id, label: d.title })),
    recording: await loadRecordingView(db, decision, app, docs),
    regional: regional === true,
    transmittalStarted: transmittal !== undefined,
    transmittal:
      transmittalItems === null
        ? null
        : {
            checklist: transmittalItems,
            itemChoices: transmittalItems.map((i) => ({
              id: i.itemId,
              label: i.recipientName ?? i.channel,
            })),
          },
    graph,
    offerFinalApproval: waits,
    recordingPeriod: recordingPeriod(),
    significantText: decision.significant === null ? null : decision.significant ? 'Yes' : 'No',
    lastApprovalText: waits
      ? finality === null
        ? 'Not yet'
        : formatCivilDate(finality.finalOn)
      : null,
    offerLastApprovalLater: waits && finality === null && isApprovingOutcome(decision.outcome),
    nodeChoices: nodes.map((n, i) => ({
      id: n.id,
      label: `${graph[i]?.kindLabel ?? ''}, ${graph[i]?.dateText ?? ''}`,
    })),
  }
}
