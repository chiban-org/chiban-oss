import { z } from 'zod'
import type { Tx } from '@/db/client'
import { rtkTimeStatements } from '@/db/schema'
import { emitCaseEvent } from '@/features/lifecycle/events/caseEvents'
import type { RecordedMove } from '@/features/lifecycle/kinds/registry'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import { civilDateSchema } from '@/features/packs/schema'
import { recordSystemEvent } from '@/features/records/recordEvents'

export const TIME_STATEMENT_OUTCOME = 'time_statement'
export const TIME_STATEMENT_EVENT = 'rtk_time_statement'
export const ACKNOWLEDGED_OUTCOME = 'acknowledged'

const StatementSchema = z.object({
  statedDate: civilDateSchema,
  delayReason: z.string(),
  inspectionPlace: z.string().nullable(),
  inspectionTime: z.string().nullable(),
  costEstimate: z.array(z.object({ label: z.string(), cents: z.number().int() })),
})

export const RecordsKindInputSchema = z.object({ timeStatement: StatementSchema.optional() })

export type RecordsKindInput = z.input<typeof RecordsKindInputSchema>

async function recordTimeStatement(tx: Tx, move: RecordedMove, signal: AbortSignal): Promise<void> {
  if (move.outcome !== TIME_STATEMENT_OUTCOME) return
  const parsed = RecordsKindInputSchema.safeParse(move.kindInput)
  const statement = parsed.success ? parsed.data.timeStatement : undefined
  if (statement === undefined) return
  await tx.insert(rtkTimeStatements).values({
    requestId: move.case.id,
    caseTransitionId: move.transitionId,
    statedOn: move.effectiveOn,
    ...statement,
  })
  await emitCaseEvent(tx, move.case, TIME_STATEMENT_EVENT, move.effectiveOn, signal, {
    payload: { stated_due: statement.statedDate },
    now: move.recordedAt,
  })
}

export async function afterRecordsMove(
  tx: Tx,
  move: RecordedMove,
  signal: AbortSignal,
): Promise<void> {
  await recordTimeStatement(tx, move, signal)
  if (isTerminalCategory(move.toCategory)) {
    await recordSystemEvent(
      tx,
      { kind: 'request_completed', rtkRequestId: move.case.id },
      move.effectiveOn,
    )
  }
}
