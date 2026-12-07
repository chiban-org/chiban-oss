import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { Db, DbOrTx, Tx } from '@/db/client'
import { appealNodes, applications, boardDecisions, projects } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { isPackBoardKind } from '@/features/boards/boardFunctions'
import { boardOfApplication } from '@/features/boards/boardOf'
import { startClocksFor } from '@/features/clocks/startClocks'
import { deliverToLateMember } from '@/features/lifecycle/links/memberDelivery'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { BoardKind } from '@/features/packs/schema'
import { isApprovingOutcome, PROJECT_FINAL_APPROVAL } from '@/features/projects/finalApprovalEvent'
import { declareOnProject, finalityOf } from '@/features/projects/legacyFinality'
import {
  ensureProjectCase,
  projectCaseOf,
  projectLifecycleOf,
} from '@/features/projects/projectCases'
import {
  type ProjectFinality,
  projectCaseFinality,
  recordFinalApproval,
} from '@/features/projects/projectFinalApproval'
import { isAfterTownToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type { ProjectFinality }
export { isApprovingOutcome, PROJECT_FINAL_APPROVAL }

export function packWaitsForFinalApproval(pack: Pack = loadPack()): boolean {
  return pack.rules.some((r) => r.kind === 'clock' && r.startEvent === PROJECT_FINAL_APPROVAL)
}

export function ruleWaitsForFinalApproval(ruleKey: string, pack: Pack = loadPack()): boolean {
  return pack.rules.some(
    (r) => r.kind === 'clock' && r.key === ruleKey && r.startEvent === PROJECT_FINAL_APPROVAL,
  )
}

export async function projectFinality(
  db: DbOrTx,
  projectId: string,
  signal: AbortSignal,
): Promise<ProjectFinality | null> {
  signal.throwIfAborted()
  if (projectLifecycleOf() !== null) {
    const ref = await projectCaseOf(db, projectId)
    return ref === null ? null : await projectCaseFinality(db, ref)
  }
  const [row] = await db
    .select({
      finalApprovalOn: projects.finalApprovalOn,
      finalReviewBoard: projects.finalReviewBoard,
    })
    .from(projects)
    .where(eq(projects.id, projectId))
  return row === undefined ? null : finalityOf(row)
}

export async function applicationProjectFinality(
  db: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<ProjectFinality | null> {
  signal.throwIfAborted()
  if (projectLifecycleOf() !== null) {
    const [app] = await db
      .select({ projectId: applications.projectId })
      .from(applications)
      .where(eq(applications.id, applicationId))
    return app === undefined ? null : await projectFinality(db, app.projectId, signal)
  }
  const [row] = await db
    .select({
      finalApprovalOn: projects.finalApprovalOn,
      finalReviewBoard: projects.finalReviewBoard,
    })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .where(eq(applications.id, applicationId))
  return row === undefined ? null : finalityOf(row)
}

export interface FinalApprovalDeclaration {
  declared: boolean | undefined
  applicationId: string | null
  outcome: string | null
  votedOn: CivilDate
  boardKind: BoardKind | null
  actorUserId: string
  decisionId: string | null
  appealNodeId?: string
  now?: Date
}

type Joined = FinalApprovalDeclaration & {
  applicationId: string
  boardKind: BoardKind
  outcome: string
}

function joinsFinalProject(input: FinalApprovalDeclaration): input is Joined {
  return (
    input.applicationId !== null &&
    input.boardKind !== null &&
    isApprovingOutcome(input.outcome) &&
    packWaitsForFinalApproval()
  )
}

async function lockedProjectOf(tx: Tx, applicationId: string) {
  const [member] = await tx
    .select({ projectId: applications.projectId })
    .from(applications)
    .where(eq(applications.id, applicationId))
  if (member === undefined) return undefined
  const [row] = await tx
    .select({
      id: projects.id,
      finalApprovalOn: projects.finalApprovalOn,
      finalReviewBoard: projects.finalReviewBoard,
    })
    .from(projects)
    .where(eq(projects.id, member.projectId))
    .for('no key update')
  return row
}

async function declareOnProjectCase(
  tx: Tx,
  projectId: string,
  input: Joined,
  signal: AbortSignal,
): Promise<Result<boolean, 'already_final'>> {
  const now = input.now ?? new Date()
  if (input.declared !== true) {
    const member = { kind: 'application' as const, id: input.applicationId }
    if ((await projectCaseOf(tx, projectId)) !== null)
      await deliverToLateMember(tx, member, signal, now)
    return ok(false)
  }
  const ref = await ensureProjectCase(tx, projectId, input.votedOn, signal)
  if (ref === null) return ok(false)
  const move = { on: input.votedOn, board: input.boardKind, userId: input.actorUserId, now }
  const recorded = await recordFinalApproval(tx, ref, move, signal)
  return recorded.ok ? ok(true) : err(recorded.error)
}

export async function declareFinalApproval(
  tx: Tx,
  input: FinalApprovalDeclaration,
  signal: AbortSignal,
): Promise<Result<void, 'already_final'>> {
  if (!joinsFinalProject(input)) return ok(undefined)
  signal.throwIfAborted()
  await lockClosuresShared(tx)
  const project = await lockedProjectOf(tx, input.applicationId)
  if (project === undefined) return ok(undefined)
  const declared =
    projectLifecycleOf() === null
      ? await declareOnProject(tx, project, input, signal)
      : await declareOnProjectCase(tx, project.id, input, signal)
  if (!declared.ok) return err(declared.error)
  if (!declared.value) return ok(undefined)
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: input.actorUserId },
      action: 'project.final_approval',
      entityType: 'project',
      entityId: project.id,
      after: {
        finalApprovalOn: input.votedOn,
        finalReviewBoard: input.boardKind,
        decisionId: input.decisionId,
        ...(input.appealNodeId === undefined ? {} : { appealNodeId: input.appealNodeId }),
      },
    },
    signal,
  )
  return ok(undefined)
}

export type MarkFinalApprovalError =
  | 'forbidden'
  | 'not_found'
  | 'invalid_state'
  | 'future_date'
  | 'before_vote'
  | 'already_final'

export async function markLastMunicipalApproval(
  db: Db,
  actor: Actor,
  input: { decisionId: string; approvedOn: CivilDate },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, MarkFinalApprovalError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.approvedOn, now, signal)) return err('future_date')
  return await transactionResult<void, MarkFinalApprovalError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const [decision] = await tx
      .select()
      .from(boardDecisions)
      .where(eq(boardDecisions.id, input.decisionId))
    if (decision === undefined) return err('not_found')
    const app = await loadApplicationContext(tx, decision.applicationId, signal)
    if (app === null) return err('not_found')
    const boardKind = boardOfApplication(app)
    if (boardKind === null || !isApprovingOutcome(decision.outcome) || !packWaitsForFinalApproval())
      return err('invalid_state')
    if (compareCivil(input.approvedOn, decision.votedOn as CivilDate) < 0) return err('before_vote')
    return await declareFinalApproval(
      tx,
      {
        declared: true,
        applicationId: app.id,
        outcome: decision.outcome,
        votedOn: input.approvedOn,
        boardKind,
        actorUserId: actor.userId,
        decisionId: decision.id,
        now,
      },
      signal,
    )
  })
}
