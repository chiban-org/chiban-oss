import { and, desc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { appealNodes, appeals, caseLinks, caseTransitions, clocks } from '@/db/schema'
import { recordAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { type OpenAppealInput, openAppeal } from '@/features/appeals/openAppeal'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { placeHold } from '@/features/lifecycle/holds/caseHolds'
import type { StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { XX_APPEAL_CASES, XX_APPEAL_ROUTES } from '@/test/packs/xx/appealLifecycles'
import type { CivilDate } from '@/types/civilDate'
import type { Result } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate

const BOARD_VOTE = {
  motion: 'Grant the variance.',
  votes_for: 3,
  votes_against: 0,
  votes_abstain: 0,
  votes_recused: 0,
}

export interface AppealCaseWorld {
  world: AppLifecycleWorld
  app: string
  decisionNodeId: string
  decisionMoveId: string
  adminNodeId: string
  appealApp: string
}

async function decidedVariance(db: Db, world: AppLifecycleWorld) {
  const mover = applicationMover(db, world, '2027-04-01')
  const app = await mover.made('under_review', 'VAR')
  const decided = await mover.move(
    app,
    world.staff,
    {
      purpose: 'decide',
      outcome: 'approved',
      payload: BOARD_VOTE,
      decidedBy: { kind: 'body', boardId: world.reviewPanelId },
    },
    '2027-04-15',
  )
  if (!decided.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(decided.error))
  const [node] = await db
    .select()
    .from(appealNodes)
    .where(and(eq(appealNodes.applicationId, app), eq(appealNodes.kind, 'appeals_decision')))
  const [move] = await db
    .select({ id: caseTransitions.id })
    .from(caseTransitions)
    .where(and(eq(caseTransitions.caseId, app), eq(caseTransitions.transitionKey, 'decide')))
  if (node === undefined || move === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'the decision wrote no node')
  }
  return { app, decisionNodeId: node.id, decisionMoveId: move.id }
}

async function administrativeDecision(db: Db, world: AppLifecycleWorld): Promise<string> {
  const permit = await makeApplication(db, world, { state: 'issued' }, at('2027-04-01'))
  const root = await recordAdministrativeDecision(
    db,
    world.staff,
    { applicationNumber: permit.number, occurredOn: d('2027-04-15'), now: at('2027-04-15') },
    signal,
  )
  if (!root.ok) throw new AppError(ErrorIds.DB_INVARIANT, root.error)
  return root.value.nodeId
}

export async function setupAppealCaseWorld(
  db: Db,
  pack: StatePack = XX_APPEAL_CASES,
): Promise<AppealCaseWorld> {
  const world = await setupAppLifecycleWorld(db, pack)
  const decided = await decidedVariance(db, world)
  const appealApp = (await makeApplication(db, world, {}, at('2027-04-16'), 'VAR')).applicationId
  return { world, ...decided, adminNodeId: await administrativeDecision(db, world), appealApp }
}

export function appealCaseSteps(db: Db, w: AppealCaseWorld) {
  function parentFor(routeKey: string): { nodeId: string } {
    const route = XX_APPEAL_ROUTES.find((r) => r.key === routeKey)
    const from = route?.from
    const admin = from !== undefined && 'node' in from && from.node === 'administrative_decision'
    return { nodeId: admin ? w.adminNodeId : w.decisionNodeId }
  }
  function input(routeKey: string, filedOn: string, extra: Partial<OpenAppealInput> = {}) {
    return {
      routeKey,
      parent: parentFor(routeKey),
      filedOn: d(filedOn),
      appellantName: 'Abutting owner',
      ...extra,
    }
  }
  async function open(routeKey: string, filedOn: string, extra: Partial<OpenAppealInput> = {}) {
    return await db.transaction((tx) =>
      openAppeal(tx, w.world.staff, input(routeKey, filedOn, extra), signal, at(filedOn)),
    )
  }
  return { input, open }
}

export const ref = (id: string): CaseRef => ({ kind: 'application', id })

export async function appealRow(db: Db, appealId: string) {
  const [row] = await db.select().from(appeals).where(eq(appeals.id, appealId))
  return row
}

export async function appealsOf(db: Db, applicationId: string) {
  return await db.select().from(appeals).where(eq(appeals.applicationId, applicationId))
}

export async function nodeRow(db: Db, nodeId: string | null) {
  const [row] = await db
    .select()
    .from(appealNodes)
    .where(eq(appealNodes.id, nodeId ?? ''))
  return row
}

export async function childNodes(db: Db, nodeId: string) {
  return await db.select().from(appealNodes).where(eq(appealNodes.parentId, nodeId))
}

export async function linksTo(db: Db, applicationId: string) {
  return await db
    .select()
    .from(caseLinks)
    .where(and(eq(caseLinks.toKind, 'application'), eq(caseLinks.toId, applicationId)))
}

export async function linksFrom(db: Db, appealId: string) {
  return await db
    .select()
    .from(caseLinks)
    .where(and(eq(caseLinks.fromKind, 'appeal'), eq(caseLinks.fromId, appealId)))
}

export async function clockOf(db: Db, applicationId: string, ruleKey: string) {
  const [row] = await db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseId, applicationId), eq(clocks.ruleKey, ruleKey)))
    .orderBy(desc(clocks.createdAt))
  return row
}

export async function placeHoldOn(db: Db, applicationId: string, holdKind: string, on: string) {
  const placed = await db.transaction((tx) =>
    placeHold(
      tx,
      {
        case: ref(applicationId),
        holdKind,
        source: ref(applicationId),
        placedOn: d(on),
        byTransitionId: null,
      },
      signal,
    ),
  )
  if (!placed.ok) throw new AppError(ErrorIds.DB_INVARIANT, placed.error)
}

export function unwrap<T, E>(result: Result<T, E>): T {
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(result.error))
  return result.value
}

export function errorOf<T, E>(result: Result<T, E>): E | null {
  return result.ok ? null : result.error
}
