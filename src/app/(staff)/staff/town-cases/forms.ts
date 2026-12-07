import { z } from 'zod'
import { civilDate, optionalText, requiredText } from '@/features/input/schemas'

export const OPEN_TOWN_CASE_FORM = z.object({
  subject: requiredText('what the case is about', { max: 200 }),
  applicantName: optionalText('the petitioner', { max: 200 }),
  filedOn: civilDate('the day the case was filed'),
  lifecycleKey: requiredText('a kind of town case', { max: 100 }),
})
