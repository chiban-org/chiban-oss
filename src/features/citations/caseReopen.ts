import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import type { enforcementCases } from '@/db/schema'
import type { SystemActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { offersPurpose } from '@/features/enforcement/caseLifecycle'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

const CITATION_REOPENER: SystemActor = { kind: 'system', job: 'enforcement.citation_response' }

type CaseRow = typeof enforcementCases.$inferSelect

export async function reopenCaseForResponse(
  tx: Tx,
  actor: Actor,
  input: { kase: CaseRow; receivedOn: CivilDate },
  run: { signal: AbortSignal; now: Date },
): Promise<void> {
  const { kase } = input
  if (!offersPurpose(kase, 'reopen')) return
  const moved = await moveCase(
    tx,
    CITATION_REOPENER,
    {
      case: { kind: 'enforcement_case', id: kase.id },
      purpose: 'reopen',
      effectiveOn: await townToday(tx, run.now, run.signal),
    },
    run.signal,
    run.now,
  )
  if (!moved.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The case of a citation could not be reopened', {
      caseId: kase.id,
      error: moved.error,
    })
  }
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'enforcement.case_reopened',
      entityType: 'enforcement_case',
      entityId: kase.id,
      before: { status: kase.state, closedOn: kase.closedOn },
      after: {
        status: moved.value.state,
        reason: `A timely response dated ${formatCivilDate(input.receivedOn)} superseded the default order.`,
      },
    },
    run.signal,
  )
}
