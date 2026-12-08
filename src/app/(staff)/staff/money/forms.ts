import { z } from 'zod'
import { optionalRecordId } from '@/features/input/optionalRecordId'
import { civilDate, optionalText, recordId, requiredText } from '@/features/input/schemas'

export const PAYOUT_FORM = z.object({
  payableId: recordId('what the town owes'),
  paidOn: civilDate('the date paid'),
  payeePartyId: optionalRecordId('Choose a party of this case.'),
  payeeName: optionalText('the payee', { max: 200 }),
  method: requiredText('how it was paid', { max: 50 }),
  reference: requiredText('the check or transfer reference', { max: 200 }),
  reversesEntryId: optionalRecordId('Choose a payment.'),
})
