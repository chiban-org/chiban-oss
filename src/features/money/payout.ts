import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { projectParties, townPayablePayouts, townPayables } from '@/db/schema'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import type { ReversalDeps } from '@/features/ledger/reversalSupport'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { Accrual } from '@/features/packs/schema/vocabulary/refunds'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { mayPayOut } from './escrow'
import { accruedCents } from './payableAccrual'
import { payeeAnyoneFor } from './payables'
import { type LedgerPart, reverseLedgerPart } from './payoutLedger'

export type Payee = { partyId: string } | { name: string }

export interface PayoutInput {
  payableId: string
  paidOn: CivilDate
  payee: Payee
  method: string
  reference: string
  reversesEntryId?: string
  processorDeps?: ReversalDeps
}

export type PayoutError =
  | 'forbidden'
  | 'not_found'
  | 'already_closed'
  | 'payee_not_party'
  | 'entry_required'
  | 'over_reversed'
  | 'not_a_payment'
  | 'not_this_account'
  | 'payee_not_payer'
  | 'refund_pending'

type PayableRow = typeof townPayables.$inferSelect

async function lockPayable(tx: Tx, payableId: string): Promise<PayableRow | undefined> {
  const [row] = await tx
    .select()
    .from(townPayables)
    .where(eq(townPayables.id, payableId))
    .for('update')
  return row
}

async function paidSoFar(tx: Tx, payableId: string): Promise<{ paid: number; pending: number }> {
  const sum = (status: 'paid' | 'pending') =>
    sql<number>`coalesce(sum(${townPayablePayouts.cents}) filter (where ${townPayablePayouts.status} = ${status}), 0)::int`
  const [row] = await tx
    .select({ paid: sum('paid'), pending: sum('pending') })
    .from(townPayablePayouts)
    .where(eq(townPayablePayouts.payableId, payableId))
  return { paid: row?.paid ?? 0, pending: row?.pending ?? 0 }
}

async function payeeName(
  tx: Tx,
  payable: PayableRow,
  payee: Payee,
): Promise<
  Result<{ name: string; partyId: string | null; userId: string | null }, 'payee_not_party'>
> {
  if ('name' in payee) {
    return payeeAnyoneFor(loadPack().payableKinds, payable.kind) && payee.name.trim() !== ''
      ? ok({ name: payee.name.trim(), partyId: null, userId: null })
      : err('payee_not_party')
  }
  const ref: CaseRef = { kind: payable.caseKind, id: payable.caseId }
  const row = await lockCaseRow(tx, ref)
  if (row?.projectId === null || row?.projectId === undefined) return err('payee_not_party')
  const [party] = await tx
    .select({ name: projectParties.name, userId: projectParties.userId })
    .from(projectParties)
    .where(
      and(
        eq(projectParties.id, payee.partyId),
        eq(projectParties.projectId, row.projectId),
        isNull(projectParties.removedAt),
      ),
    )
  return party === undefined
    ? err('payee_not_party')
    : ok({ name: party.name, partyId: payee.partyId, userId: party.userId })
}

function accruedTo(payable: PayableRow, paidOn: CivilDate): number {
  return payable.accruesFrom === null
    ? 0
    : accruedCents(
        payable.principalCents,
        payable.accrual as Accrual | null,
        payable.accruesFrom as CivilDate,
        paidOn,
      )
}

function payoutAmount(
  payable: PayableRow,
  before: { paid: number; pending: number },
  ledger: LedgerPart,
  paidOn: CivilDate,
): { settles: boolean; cents: number } {
  const settles =
    !ledger.pending &&
    before.pending === 0 &&
    before.paid + ledger.cents >= payable.ledgerRefundableCents
  const rest = payable.principalCents - payable.ledgerRefundableCents + accruedTo(payable, paidOn)
  return { settles, cents: ledger.cents + (settles ? rest : 0) }
}

export async function payOut(
  tx: Tx,
  input: PayoutInput,
  actor: Actor,
  signal: AbortSignal,
): Promise<Result<{ payoutId: string }, PayoutError>> {
  signal.throwIfAborted()
  if (!(await mayPayOut(tx, actor, signal))) return err('forbidden')
  await lockClosuresShared(tx)
  const payable = await lockPayable(tx, input.payableId)
  if (payable === undefined) return err('not_found')
  if (payable.closedOn !== null) return err('already_closed')
  await lockCaseRow(tx, { kind: payable.caseKind, id: payable.caseId })
  const payee = await payeeName(tx, payable, input.payee)
  if (!payee.ok) return payee
  const before = await paidSoFar(tx, payable.id)
  const wanted = payable.ledgerRefundableCents - before.paid - before.pending
  if (payable.ledgerRefundableCents > 0 && wanted <= 0) return err('refund_pending')
  const ledger = await reverseLedgerPart(tx, payable, {
    entryId: input.reversesEntryId,
    wanted,
    payee: payee.value,
    actor,
    signal,
    ...(input.processorDeps === undefined ? {} : { deps: input.processorDeps }),
  })
  if (!ledger.ok) return ledger
  const { settles, cents } = payoutAmount(payable, before, ledger.value, input.paidOn)
  const [payout] = await tx
    .insert(townPayablePayouts)
    .values({
      payableId: payable.id,
      paidOn: input.paidOn,
      cents,
      payeePartyId: payee.value.partyId,
      payeeName: payee.value.name,
      method: input.method,
      reference: input.reference,
      ledgerEntryId: ledger.value.entryId,
      status: ledger.value.pending ? 'pending' : 'paid',
      refundObjectId: ledger.value.refundObjectId,
      recordedBy: actor.userId,
    })
    .returning({ id: townPayablePayouts.id })
  if (settles) {
    await tx
      .update(townPayables)
      .set({ closedOn: input.paidOn })
      .where(eq(townPayables.id, payable.id))
  }
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'payable.payout',
      entityType: 'town_payable',
      entityId: payable.id,
      after: { cents, payee: payee.value.name, closed: settles },
    },
    signal,
  )
  return ok({ payoutId: payout?.id ?? '' })
}
