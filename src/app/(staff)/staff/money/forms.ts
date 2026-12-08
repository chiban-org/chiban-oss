import { z } from 'zod'
import { optionalRecordId } from '@/features/input/optionalRecordId'
import {
  choice,
  civilDate,
  moneyCents,
  optionalText,
  recordId,
  requiredText,
} from '@/features/input/schemas'

export const PAYOUT_FORM = z.object({
  payableId: recordId('what the town owes'),
  paidOn: civilDate('the date paid'),
  payeePartyId: optionalRecordId('Choose a party of this case.'),
  payeeName: optionalText('the payee', { max: 200 }),
  method: requiredText('how it was paid', { max: 50 }),
  reference: requiredText('the check or transfer reference', { max: 200 }),
  reversesEntryId: optionalRecordId('Choose a payment.'),
})

const account = () => recordId('an escrow account')

export const ESCROW_DEPOSIT_FORM = z.object({
  accountId: account(),
  depositedOn: civilDate('the date deposited'),
  amount: moneyCents('the deposit'),
  method: choice('how it was paid', ['cash', 'check'] as const),
  checkNumber: optionalText('the check number', { max: 50 }),
  payerName: requiredText('the payer name', { max: 200 }),
})

export const ESCROW_VOUCHER_FORM = z.object({
  accountId: account(),
  voucherOn: civilDate('the voucher date'),
  amount: moneyCents('the voucher amount'),
  professional: requiredText('the professional paid', { max: 200 }),
  documentId: recordId('the invoice'),
})

export const CLOSE_ESCROW_FORM = z.object({
  accountId: account(),
  closedOn: civilDate('the date closed'),
})
