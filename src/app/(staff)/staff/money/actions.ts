'use server'

import { transactionResult } from '@/db/transactionResult'
import { type Payee, type PayoutError, payOut } from '@/features/money/payout'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { PAYOUT_FORM } from './forms'

const PAYOUT_COPY = new Map<PayoutError, string>([
  ['not_found', 'That payable no longer exists.'],
  ['already_closed', 'This has already been paid out.'],
  ['payee_not_party', 'Pay a party of this case.'],
  ['entry_required', 'Choose the payment to refund from.'],
  ['not_this_account', 'Choose a deposit made to this escrow account.'],
  ['payee_not_payer', 'A card payment is refunded only to the person who paid it.'],
  ['refund_pending', 'A card refund for this is still pending at the processor.'],
])

function payoutCopy(error: PayoutError): string {
  return PAYOUT_COPY.get(error) ?? errorCopy(error)
}

function payeeOf(input: { payeePartyId: string | null; payeeName: string | null }): Payee | null {
  if (input.payeePartyId !== null) return { partyId: input.payeePartyId }
  return input.payeeName === null ? null : { name: input.payeeName }
}

export async function payOutAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, PAYOUT_FORM, async ({ db, actor, signal }, input) => {
    const payee = payeeOf(input)
    if (payee === null) return refuseField('payeePartyId', 'Choose a party or name the payee.')
    const paid = await transactionResult(db, (tx) =>
      payOut(
        tx,
        {
          payableId: input.payableId,
          paidOn: input.paidOn,
          payee,
          method: input.method,
          reference: input.reference,
          ...(input.reversesEntryId === null ? {} : { reversesEntryId: input.reversesEntryId }),
        },
        actor,
        signal,
      ),
    )
    return paid.ok
      ? { ok: true, message: 'Payout recorded.' }
      : { ok: false, error: payoutCopy(paid.error) }
  })
}
