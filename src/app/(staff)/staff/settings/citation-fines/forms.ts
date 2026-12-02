import { z } from 'zod'
import {
  checkbox,
  choice,
  civilDate,
  optionalMoneyCents,
  recordId,
  requiredText,
} from '@/features/input/schemas'

export const FINE_MODELS = ['single', 'two_fines'] as const

export const ADD_FINE_ENTRY_FORM = z.object({
  offerKey: requiredText('the group of violations', { max: 64 }),
  ordinanceSection: requiredText('the ordinance section', { max: 200 }),
  label: requiredText('a short description', { max: 200 }),
  model: choice('how the fine is set', FINE_MODELS),
  fine: optionalMoneyCents('the fine', { min: 1 }),
  uncontestedFine: optionalMoneyCents('the fine if not contested', { min: 1 }),
  contestedMax: optionalMoneyCents('the most the board may impose', { min: 1 }),
  effectiveFrom: civilDate('the date the fine takes effect'),
  civilOffenseConfirmed: checkbox(),
})

export const END_FINE_ENTRY_FORM = z.object({
  entryId: recordId('a fine schedule entry'),
  effectiveTo: civilDate('the date the fine ends'),
})
