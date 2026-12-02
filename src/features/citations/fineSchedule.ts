import { and, asc, eq, gt, isNull, lte, or } from 'drizzle-orm'
import type { Db, DbOrTx, Tx } from '@/db/client'
import { citationFineSchedule, type FineEntryRow, type ProvisionKind } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { offerCovers, packCitationRule } from '@/features/citations/citationRule'
import { conditionsOpenForCase, conditionsOpenNow } from '@/features/citations/optionCutoff'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type FineModel =
  | { kind: 'single'; fineCents: number }
  | { kind: 'two_fines'; uncontestedFineCents: number; contestedMaxCents: number }

export interface FineEntryInput {
  offerKey: string
  ordinanceSection: string
  label: string
  fine: FineModel
  effectiveFrom: CivilDate
  civilOffenseConfirmed: boolean
}

export type AddFineEntryError =
  | 'forbidden'
  | 'no_citation_rule'
  | 'unknown_offer'
  | 'not_confirmed'
  | 'invalid_fine'

export interface FineEntryView extends FineEntryRow {
  offerLabel: string
  offerOpenNow: boolean
}

function validFine(fine: FineModel): boolean {
  if (fine.kind === 'single') return Number.isInteger(fine.fineCents) && fine.fineCents > 0
  return (
    Number.isInteger(fine.uncontestedFineCents) &&
    Number.isInteger(fine.contestedMaxCents) &&
    fine.uncontestedFineCents > 0 &&
    fine.contestedMaxCents > fine.uncontestedFineCents
  )
}

function fineColumns(fine: FineModel) {
  return fine.kind === 'single'
    ? { fineCents: fine.fineCents, uncontestedFineCents: null, contestedMaxCents: null }
    : {
        fineCents: null,
        uncontestedFineCents: fine.uncontestedFineCents,
        contestedMaxCents: fine.contestedMaxCents,
      }
}

export async function addFineEntry(
  db: Db,
  actor: Actor,
  input: FineEntryInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ entryId: string }, AddFineEntryError>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'config.edit', signal)).ok) {
    return err('forbidden')
  }
  const rule = packCitationRule()
  if (rule === null) return err('no_citation_rule')
  if (!rule.offers.some((o) => o.key === input.offerKey)) return err('unknown_offer')
  if (!input.civilOffenseConfirmed) return err('not_confirmed')
  if (!validFine(input.fine)) return err('invalid_fine')
  return await transactionResult(db, async (tx: Tx) => {
    const [row] = await tx
      .insert(citationFineSchedule)
      .values({
        offerKey: input.offerKey,
        ordinanceSection: input.ordinanceSection.trim(),
        label: input.label.trim(),
        ...fineColumns(input.fine),
        effectiveFrom: input.effectiveFrom,
        civilOffenseConfirmedBy: actor.userId,
        civilOffenseConfirmedAt: now,
        createdBy: actor.userId,
      })
      .returning({ id: citationFineSchedule.id })
    const entryId = row?.id ?? ''
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.fine_entry_added',
        entityType: 'citation_fine_entry',
        entityId: entryId,
        after: { offerKey: input.offerKey, ordinanceSection: input.ordinanceSection },
      },
      signal,
    )
    return ok({ entryId })
  })
}

export type EndFineEntryError = 'forbidden' | 'not_found' | 'already_ended' | 'before_start'

export async function endFineEntry(
  db: Db,
  actor: Actor,
  input: { entryId: string; effectiveTo: CivilDate },
  signal: AbortSignal,
): Promise<Result<void, EndFineEntryError>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'config.edit', signal)).ok) {
    return err('forbidden')
  }
  return await transactionResult(db, async (tx: Tx) => {
    const [entry] = await tx
      .select()
      .from(citationFineSchedule)
      .where(eq(citationFineSchedule.id, input.entryId))
      .for('update')
    if (entry === undefined) return err('not_found')
    if (entry.effectiveTo !== null) return err('already_ended')
    if (input.effectiveTo <= entry.effectiveFrom) return err('before_start')
    await tx
      .update(citationFineSchedule)
      .set({ effectiveTo: input.effectiveTo })
      .where(eq(citationFineSchedule.id, entry.id))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.fine_entry_ended',
        entityType: 'citation_fine_entry',
        entityId: entry.id,
        after: { effectiveTo: input.effectiveTo },
      },
      signal,
    )
    return ok(undefined)
  })
}

export async function listFineEntries(db: DbOrTx, signal: AbortSignal): Promise<FineEntryView[]> {
  signal.throwIfAborted()
  const rule = packCitationRule()
  if (rule === null) return []
  const rows = await db
    .select()
    .from(citationFineSchedule)
    .orderBy(asc(citationFineSchedule.ordinanceSection), asc(citationFineSchedule.effectiveFrom))
  const views: FineEntryView[] = []
  for (const row of rows) {
    const offer = rule.offers.find((o) => o.key === row.offerKey)
    views.push({
      ...row,
      offerLabel: offer?.label ?? row.offerKey,
      offerOpenNow: offer !== undefined && (await conditionsOpenNow(db, offer.when, signal)),
    })
  }
  return views
}

export async function entriesOfferedFor(
  tx: DbOrTx,
  input: { caseCreatedAt: Date; provisionKind: ProvisionKind; on: CivilDate },
  signal: AbortSignal,
): Promise<FineEntryRow[]> {
  signal.throwIfAborted()
  const rule = packCitationRule()
  if (rule === null) return []
  const covering = rule.offers.filter((o) => offerCovers(o, input.provisionKind))
  const open: string[] = []
  for (const offer of covering) {
    if (await conditionsOpenForCase(tx, offer.when, input.caseCreatedAt, signal)) {
      open.push(offer.key)
    }
  }
  if (open.length === 0) return []
  const rows = await tx
    .select()
    .from(citationFineSchedule)
    .where(
      and(
        lte(citationFineSchedule.effectiveFrom, input.on),
        or(
          isNull(citationFineSchedule.effectiveTo),
          gt(citationFineSchedule.effectiveTo, input.on),
        ),
      ),
    )
    .orderBy(asc(citationFineSchedule.ordinanceSection), asc(citationFineSchedule.createdAt))
  return rows.filter((r) => open.includes(r.offerKey))
}
