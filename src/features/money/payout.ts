import { and, eq, isNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { projectParties, townPayablePayouts, townPayables } from '@/db/schema'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { Accrual } from '@/features/packs/schema/vocabulary/refunds'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { accruedCents } from './payableAccrual'
import { payeeAnyoneFor } from './payables'
import { reverseLedgerPart } from './payoutLedger'

export type Payee = { partyId: string } | { name: string }

export interface PayoutInput {
  payableId: string
  paidOn: CivilDate
  payee: Payee
  method: string
  reference: string
  reversesEntryId?: string
}

export type PayoutError =
  | 'forbidden'
  | 'not_found'
  | 'already_closed'
  | 'payee_not_party'
  | 'entry_required'
  | 'over_reversed'
  | 'not_a_payment'

type PayableRow = typeof townPayables.$inferSelect

async function lockPayable(tx: Tx, payableId: string): Promise<PayableRow | undefined> {
  const [row] = await tx
    .select()
    .from(townPayables)
    .where(eq(townPayables.id, payableId))
    .for('update')
  return row
}

async function payeeName(
  tx: Tx,
  payable: PayableRow,
  payee: Payee,
): Promise<Result<{ name: string; partyId: string | null }, 'payee_not_party'>> {
  if ('name' in payee) {
    return payeeAnyoneFor(loadPack().payableKinds, payable.kind) && payee.name.trim() !== ''
      ? ok({ name: payee.name.trim(), partyId: null })
      : err('payee_not_party')
  }
  const ref: CaseRef = { kind: payable.caseKind, id: payable.caseId }
  const row = await lockCaseRow(tx, ref)
  if (row?.projectId === null || row?.projectId === undefined) return err('payee_not_party')
  const [party] = await tx
    .select({ name: projectParties.name })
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
    : ok({ name: party.name, partyId: payee.partyId })
}

export async function payOut(
  tx: Tx,
  input: PayoutInput,
  actor: Actor,
  signal: AbortSignal,
): Promise<Result<{ payoutId: string }, PayoutError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(tx, actor.userId, 'payment.refund_void_correct', signal)
  if (!allowed.ok) return err('forbidden')
  await lockClosuresShared(tx)
  const payable = await lockPayable(tx, input.payableId)
  if (payable === undefined) return err('not_found')
  if (payable.closedOn !== null) return err('already_closed')
  await lockCaseRow(tx, { kind: payable.caseKind, id: payable.caseId })
  const payee = await payeeName(tx, payable, input.payee)
  if (!payee.ok) return payee
  const accrued =
    payable.accruesFrom === null
      ? 0
      : accruedCents(
          payable.principalCents,
          payable.accrual as Accrual | null,
          payable.accruesFrom as CivilDate,
          input.paidOn,
        )
  const ledger = await reverseLedgerPart(tx, payable, {
    entryId: input.reversesEntryId,
    actor,
    signal,
  })
  if (!ledger.ok) return ledger
  const [payout] = await tx
    .insert(townPayablePayouts)
    .values({
      payableId: payable.id,
      paidOn: input.paidOn,
      cents: payable.principalCents + accrued,
      payeePartyId: payee.value.partyId,
      payeeName: payee.value.name,
      method: input.method,
      reference: input.reference,
      ledgerEntryId: ledger.value,
      recordedBy: actor.userId,
    })
    .returning({ id: townPayablePayouts.id })
  await tx
    .update(townPayables)
    .set({ closedOn: input.paidOn })
    .where(eq(townPayables.id, payable.id))
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'payable.payout',
      entityType: 'town_payable',
      entityId: payable.id,
      after: { cents: payable.principalCents + accrued, payee: payee.value.name },
    },
    signal,
  )
  return ok({ payoutId: payout?.id ?? '' })
}
