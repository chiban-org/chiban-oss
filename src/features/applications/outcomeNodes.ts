import { JOB_NAMES } from '@/constants/jobNames'
import type { Tx } from '@/db/client'
import { appealNodes } from '@/db/schema'
import { writeAudit } from '@/features/audit/writeAudit'
import type { DecisionOutcome } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export type OutcomeNodeKind =
  | 'legislative_decision'
  | 'planning_decision'
  | 'administrative_decision'

export async function addOutcomeNodeTx(
  tx: Tx,
  input: {
    kind: OutcomeNodeKind
    applicationId: string
    occurredOn: CivilDate
    outcome?: DecisionOutcome
    createdBy: string | null
    caseTransitionId?: string
  },
  signal: AbortSignal,
): Promise<{ nodeId: string }> {
  const outcome = input.outcome === undefined ? {} : { outcome: input.outcome }
  const [row] = await tx
    .insert(appealNodes)
    .values({
      kind: input.kind,
      applicationId: input.applicationId,
      occurredOn: input.occurredOn,
      createdBy: input.createdBy,
      caseTransitionId: input.caseTransitionId ?? null,
      ...outcome,
    })
    .returning({ id: appealNodes.id })
  const nodeId = row?.id ?? ''
  await writeAudit(
    tx,
    {
      actor:
        input.createdBy === null
          ? { kind: 'system', job: JOB_NAMES.CLOCKS_DAILY }
          : { kind: 'user', userId: input.createdBy },
      action: 'appeal.node.add',
      entityType: 'appeal_node',
      entityId: nodeId,
      after: {
        kind: input.kind,
        applicationId: input.applicationId,
        occurredOn: input.occurredOn,
        ...outcome,
      },
    },
    signal,
  )
  return { nodeId }
}
