import { inArray } from 'drizzle-orm'
import { JOB_NAMES } from '@/constants/jobNames'
import type { DbOrTx, Tx } from '@/db/client'
import { type CitationRow, citations, enforcementFines } from '@/db/schema'
import { type AuditActor, writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { packCitationRule } from '@/features/citations/citationRule'
import type { CivilDate } from '@/types/civilDate'

const SWEEP_ACTOR: AuditActor = { kind: 'system', job: JOB_NAMES.CLOCKS_DAILY }

export async function recordCitationFine(
  tx: Tx,
  actor: Actor | null,
  input: { citation: CitationRow; amountCents: number; imposedOn: CivilDate },
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted()
  const [row] = await tx
    .insert(enforcementFines)
    .values({
      caseId: input.citation.caseId,
      orderId: null,
      kind: 'civil_penalty',
      ruleKey: null,
      amountCents: input.amountCents,
      imposedOn: input.imposedOn,
      court: null,
      docket: null,
      citationId: input.citation.id,
      recordedBy: actor?.userId ?? null,
    })
    .returning({ id: enforcementFines.id })
  const fineId = row?.id ?? ''
  await writeAudit(
    tx,
    {
      actor: actor === null ? SWEEP_ACTOR : { kind: 'user', userId: actor.userId },
      action: 'enforcement.fine_recorded',
      entityType: 'enforcement_fine',
      entityId: fineId,
      after: {
        caseId: input.citation.caseId,
        kind: 'civil_penalty',
        amountCents: input.amountCents,
        citationId: input.citation.id,
      },
    },
    signal,
  )
  return fineId
}

export async function citationNumbersFor(
  db: DbOrTx,
  fines: readonly { citationId: string | null }[],
  signal: AbortSignal,
): Promise<Readonly<Record<string, string>>> {
  signal.throwIfAborted()
  if (packCitationRule() === null) return {}
  const ids = [...new Set(fines.flatMap((f) => (f.citationId === null ? [] : [f.citationId])))]
  if (ids.length === 0) return {}
  const rows = await db
    .select({ id: citations.id, number: citations.number })
    .from(citations)
    .where(inArray(citations.id, ids))
  return Object.fromEntries(rows.map((r) => [r.id, r.number]))
}
