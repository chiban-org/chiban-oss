'use server'

import { transactionResult } from '@/db/transactionResult'
import { depositEscrow, postVoucher } from '@/features/money/escrow'
import { closeEscrow } from '@/features/money/escrowCloseOut'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { runStaffForm } from '@/server/formInput'
import { CLOSE_ESCROW_FORM, ESCROW_DEPOSIT_FORM, ESCROW_VOUCHER_FORM } from './forms'

const ESCROW_COPY = new Map<string, string>([
  ['not_found', 'That escrow account no longer exists.'],
  ['closed', 'This escrow account is closed.'],
  ['over_balance', 'That is more than the escrow holds.'],
  ['document_not_on_case', 'Choose an invoice uploaded to this case.'],
  [
    'hold_effect_failed',
    'The hold this escrow placed could not be lifted, so the account was not closed.',
  ],
])

function settled(result: { ok: true } | { ok: false; error: string }, message: string) {
  return result.ok
    ? { ok: true as const, message }
    : { ok: false as const, error: ESCROW_COPY.get(result.error) ?? errorCopy(result.error) }
}

export async function escrowDepositAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, ESCROW_DEPOSIT_FORM, async ({ db, actor, signal }, input) =>
    settled(
      await transactionResult(db, (tx) =>
        depositEscrow(
          tx,
          {
            accountId: input.accountId,
            on: input.depositedOn,
            cents: input.amount,
            method: input.method,
            payerName: input.payerName,
            ...(input.checkNumber === null ? {} : { checkNumber: input.checkNumber }),
          },
          actor,
          signal,
        ),
      ),
      'Escrow deposit recorded.',
    ),
  )
}

export async function escrowVoucherAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, ESCROW_VOUCHER_FORM, async ({ db, actor, signal }, input) =>
    settled(
      await transactionResult(db, (tx) =>
        postVoucher(
          tx,
          {
            accountId: input.accountId,
            on: input.voucherOn,
            cents: input.amount,
            professional: input.professional,
            documentId: input.documentId,
          },
          actor,
          signal,
        ),
      ),
      'Voucher drawn from escrow.',
    ),
  )
}

export async function closeEscrowAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, CLOSE_ESCROW_FORM, async ({ db, actor, signal }, input) =>
    settled(
      await transactionResult(db, (tx) =>
        closeEscrow(tx, { accountId: input.accountId, on: input.closedOn }, actor, signal),
      ),
      'Escrow closed. What it held is now owed back.',
    ),
  )
}
