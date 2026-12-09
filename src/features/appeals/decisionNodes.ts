import { and, eq, isNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { appealNodes } from '@/db/schema'
import { boardBehaviour, functionOfBoard } from '@/features/boards/boardFunctions'
import type { AppealNodeKind, BoardKind, DecisionOutcome } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

type NodeRow = typeof appealNodes.$inferSelect

export function decisionNodeKind(boardKind: BoardKind | null): AppealNodeKind {
  if (boardKind === null) return 'administrative_decision'
  if (functionOfBoard(boardKind) === 'legislative') return 'legislative_decision'
  return boardBehaviour(boardKind).hearsAppeals ? 'appeals_decision' : 'planning_decision'
}

export async function recordDecisionNode(
  tx: Tx,
  input: {
    applicationId: string
    decisionId: string
    boardKind: BoardKind
    outcome: DecisionOutcome
    occurredOn: CivilDate
    createdBy: string
    caseTransitionId: string | null
  },
): Promise<void> {
  if (input.caseTransitionId !== null) {
    const attached = await tx
      .update(appealNodes)
      .set({ decisionId: input.decisionId })
      .where(
        and(
          eq(appealNodes.applicationId, input.applicationId),
          eq(appealNodes.caseTransitionId, input.caseTransitionId),
          isNull(appealNodes.decisionId),
        ),
      )
      .returning({ id: appealNodes.id })
    if (attached.length > 0) return
  }
  await tx.insert(appealNodes).values({
    kind: decisionNodeKind(input.boardKind),
    applicationId: input.applicationId,
    decisionId: input.decisionId,
    occurredOn: input.occurredOn,
    outcome: input.outcome,
    createdBy: input.createdBy,
    caseTransitionId: input.caseTransitionId,
  })
}

export function linkedNodeFor(parent: NodeRow, input: { kind: AppealNodeKind }): string | null {
  if (input.kind === 'board_appeal' && parent.kind === 'planning_decision') return parent.id
  if (parent.kind === 'rehearing_outcome' && input.kind === 'court_petition') return null
  return parent.linkedPlanningNodeId
}

export function statusFor(kind: AppealNodeKind, stayed: boolean): NodeRow['status'] {
  if (stayed) return 'stayed'
  return kind === 'rehearing_outcome' ? 'resolved' : 'open'
}
