import { and, eq, isNotNull } from 'drizzle-orm'
import type { Db, DbOrTx } from '@/db/client'
import { appeals, applications } from '@/db/schema'
import { applicationVisibleTo } from '@/features/access/predicates'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import {
  classificationOfApplication,
  mayRecordAppealOn,
} from '@/features/authz/classificationScope'
import { type CasePanelView, loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { activePack } from '@/features/packs/registry'
import { formatCivilDate } from '@/lib/formatDate'
import { BOARD_VOTE_COPY, COURT_RULING_COPY, RESOLUTION_COPY } from './appealOwnedMoves'
import { latestNodeOf, type NodeRow, nodeById } from './challengeNodes'

export interface AppealCaseView {
  appealId: string
  applicationId: string
  applicationNumber: string
  routeLabel: string
  filedText: string
  panel: CasePanelView
  ownedHrefs: Record<string, string>
}

async function rootOf(db: DbOrTx, node: NodeRow): Promise<NodeRow> {
  const seen = new Set<string>([node.id])
  let current = node
  while (current.parentId !== null && !seen.has(current.parentId)) {
    const parent = await nodeById(db, current.parentId)
    if (parent === null) return current
    seen.add(parent.id)
    current = parent
  }
  return current
}

async function boardVoteHref(db: DbOrTx, node: NodeRow, applicationId: string): Promise<string> {
  const root = await rootOf(db, node)
  const nodeApplication = node.applicationId ?? applicationId
  if (root.decisionId !== null && root.applicationId === nodeApplication) {
    return `/staff/boards/decisions/${root.decisionId}#appeals`
  }
  return `/staff/boards/appeals/${nodeApplication}#appeals`
}

async function ownedHrefsOf(
  db: DbOrTx,
  input: { appealId: string; applicationId: string; panel: CasePanelView },
): Promise<Record<string, string>> {
  const node = await latestNodeOf(db, input.appealId)
  const permitAppeals = `/staff/applications/${input.applicationId}#appeals`
  const hrefs: Record<string, string> = {}
  for (const move of input.panel.moves) {
    if (move.ownedBy === RESOLUTION_COPY) hrefs[move.transitionKey] = permitAppeals
    if (move.ownedBy === COURT_RULING_COPY) {
      hrefs[move.transitionKey] =
        `/staff/applications/${node?.applicationId ?? input.applicationId}#case-moves`
    }
    if (move.ownedBy === BOARD_VOTE_COPY) {
      hrefs[move.transitionKey] =
        node === null ? permitAppeals : await boardVoteHref(db, node, input.applicationId)
    }
  }
  return hrefs
}

async function mayWorkWithAppeal(
  db: DbOrTx,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<boolean> {
  if (await hasCapability(db, actor.userId, 'board.record', signal)) return true
  const classification = await classificationOfApplication(db, applicationId, signal)
  return await mayRecordAppealOn(db, actor, classification, signal)
}

export async function appealVisibility(
  db: DbOrTx,
  actor: Actor,
  appealId: string,
  signal: AbortSignal,
): Promise<'visible' | 'forbidden' | null> {
  signal.throwIfAborted()
  const [found] = await db
    .select({ applicationId: appeals.applicationId })
    .from(appeals)
    .where(eq(appeals.id, appealId))
  if (found === undefined || found.applicationId === null) return null
  if (!(await mayWorkWithAppeal(db, actor, found.applicationId, signal))) return 'forbidden'
  const [row] = await db
    .select({ id: appeals.id })
    .from(appeals)
    .innerJoin(applications, eq(applications.id, appeals.applicationId))
    .where(
      and(eq(appeals.id, appealId), applicationVisibleTo(actor), isNotNull(appeals.lifecycleKey)),
    )
  return row === undefined ? null : 'visible'
}

export async function loadAppealCaseView(
  db: Db,
  actor: Actor,
  appealId: string,
  signal: AbortSignal,
): Promise<AppealCaseView | 'forbidden' | null> {
  const seen = await appealVisibility(db, actor, appealId, signal)
  if (seen !== 'visible') return seen
  const [row] = await db
    .select({ appeal: appeals, number: applications.number })
    .from(appeals)
    .innerJoin(applications, eq(applications.id, appeals.applicationId))
    .where(and(eq(appeals.id, appealId), applicationVisibleTo(actor)))
  const applicationId = row?.appeal.applicationId ?? null
  if (row === undefined || row.appeal.lifecycleKey === null || applicationId === null) return null
  const panel = await loadCasePanel(db, { kind: 'appeal', id: appealId }, actor, signal)
  if (panel === null) return null
  const { appeal } = row
  const route = activePack().appealRoutes.find((r) => r.key === appeal.routeKey)
  const appellant = appeal.appellantName ?? ''
  return {
    appealId,
    applicationId,
    applicationNumber: row.number,
    routeLabel: route?.label ?? 'Appeal',
    filedText: `Filed ${formatCivilDate(appeal.filedOn)}${appellant === '' ? '' : ` by ${appellant}`}.`,
    panel,
    ownedHrefs: await ownedHrefsOf(db, { appealId, applicationId, panel }),
  }
}
