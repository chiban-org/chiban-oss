import { and, count, eq, isNull, ne } from 'drizzle-orm'
import { z } from 'zod'
import type { Tx } from '@/db/client'
import { developmentHolds, violationFindings } from '@/db/schema'
import { citationOpenOn } from '@/features/citations/citationPlan'
import type { MovePurpose } from '@/features/lifecycle/purposes'

export type CaseBlock =
  | 'finding_required'
  | 'reason_required'
  | 'hold_active'
  | 'citation_open'
  | 'invalid_transition'

const CaseInputSchema = z.object({
  closureReason: z.string().optional(),
  note: z.string().optional(),
})

export interface CaseMoveInput {
  closureReason: string | null
  note: string | null
}

function trimmed(value: string | undefined): string | null {
  const text = value?.trim() ?? ''
  return text === '' ? null : text
}

export function caseMoveInput(raw: unknown): CaseMoveInput {
  const parsed = CaseInputSchema.safeParse(raw ?? {})
  const value = parsed.success ? parsed.data : {}
  return { closureReason: trimmed(value.closureReason), note: trimmed(value.note) }
}

async function holdActiveOn(tx: Tx, caseId: string): Promise<boolean> {
  const [held] = await tx
    .select({ id: developmentHolds.id })
    .from(developmentHolds)
    .where(and(eq(developmentHolds.caseId, caseId), isNull(developmentHolds.releasedOn)))
    .limit(1)
  return held !== undefined
}

async function findingCount(tx: Tx, caseId: string): Promise<number> {
  const [found] = await tx
    .select({ n: count() })
    .from(violationFindings)
    .where(eq(violationFindings.caseId, caseId))
  return found?.n ?? 0
}

async function standingFinding(tx: Tx, caseId: string): Promise<boolean> {
  const [standing] = await tx
    .select({ id: violationFindings.id })
    .from(violationFindings)
    .where(and(eq(violationFindings.caseId, caseId), ne(violationFindings.status, 'withdrawn')))
    .limit(1)
  return standing !== undefined
}

async function endingBlock(tx: Tx, caseId: string): Promise<CaseBlock | null> {
  if (await holdActiveOn(tx, caseId)) return 'hold_active'
  return (await citationOpenOn(tx, caseId)) ? 'citation_open' : null
}

export async function caseMoveBlock(
  tx: Tx,
  caseId: string,
  purpose: MovePurpose | undefined,
  kindInput: unknown,
): Promise<CaseBlock | null> {
  if (purpose === 'find_violation') {
    return (await findingCount(tx, caseId)) === 0 ? 'finding_required' : null
  }
  if (purpose === 'clear') {
    return (await standingFinding(tx, caseId)) ? 'invalid_transition' : null
  }
  const closing = purpose === 'close' || purpose === 'close_shell'
  if (closing && caseMoveInput(kindInput).closureReason === null) return 'reason_required'
  if (purpose === 'resolve' || purpose === 'close') return await endingBlock(tx, caseId)
  return null
}
