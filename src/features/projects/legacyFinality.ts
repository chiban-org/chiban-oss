import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { appealNodes, applications, projects } from '@/db/schema'
import { isPackBoardKind } from '@/features/boards/boardFunctions'
import { startClocksFor } from '@/features/clocks/startClocks'
import type { BoardKind } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { isApprovingOutcome, PROJECT_FINAL_APPROVAL } from './finalApprovalEvent'
import type { ProjectFinality } from './projectFinalApproval'

const DECISION_NODE_KINDS = [
  'appeals_decision',
  'planning_decision',
  'legislative_decision',
] as const

interface LegacyProject {
  id: string
  finalApprovalOn: string | null
  finalReviewBoard: string | null
}

interface LegacyDeclaration {
  declared: boolean | undefined
  applicationId: string
  votedOn: CivilDate
  boardKind: BoardKind
}

export function finalityOf(row: {
  finalApprovalOn: string | null
  finalReviewBoard: string | null
}): ProjectFinality | null {
  const board = row.finalReviewBoard
  if (row.finalApprovalOn === null || board === null || !isPackBoardKind(board)) return null
  return { finalOn: row.finalApprovalOn as CivilDate, finalReviewBoard: board }
}

async function approvedMembers(tx: Tx, projectId: string): Promise<string[]> {
  const nodes = await tx
    .select({
      applicationId: appealNodes.applicationId,
      outcome: appealNodes.outcome,
    })
    .from(appealNodes)
    .innerJoin(applications, eq(applications.id, appealNodes.applicationId))
    .where(
      and(
        eq(applications.projectId, projectId),
        inArray(appealNodes.kind, [...DECISION_NODE_KINDS]),
      ),
    )
    .orderBy(asc(applications.seq), desc(appealNodes.occurredOn), desc(appealNodes.createdAt))
  const latest = new Map<string, string | null>()
  for (const node of nodes) {
    if (node.applicationId !== null && !latest.has(node.applicationId))
      latest.set(node.applicationId, node.outcome)
  }
  return [...latest].filter(([, outcome]) => isApprovingOutcome(outcome)).map(([id]) => id)
}

export async function declareOnProject(
  tx: Tx,
  project: LegacyProject,
  input: LegacyDeclaration,
  signal: AbortSignal,
): Promise<Result<boolean, 'already_final'>> {
  const finality = finalityOf(project)
  if (input.declared !== true) {
    if (finality === null) return ok(false)
    await startClocksFor(
      tx,
      input.applicationId,
      PROJECT_FINAL_APPROVAL,
      finality.finalOn,
      signal,
      { finalReviewBoard: finality.finalReviewBoard },
    )
    return ok(false)
  }
  if (finality !== null) return err('already_final')
  await tx
    .update(projects)
    .set({ finalApprovalOn: input.votedOn, finalReviewBoard: input.boardKind })
    .where(eq(projects.id, project.id))
  for (const applicationId of await approvedMembers(tx, project.id)) {
    await startClocksFor(tx, applicationId, PROJECT_FINAL_APPROVAL, input.votedOn, signal, {
      finalReviewBoard: input.boardKind,
    })
  }
  return ok(true)
}
