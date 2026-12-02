import { z } from 'zod'
import { recordId } from '@/features/input/schemas'
import { valueList } from './formFields'

const applicationId = () => recordId('an application')

export const PREPARE_RECEIPT_FORM = z.object({ applicationId: applicationId() })

export const MUNICIPALITIES_FORM = z.object({
  applicationId: applicationId(),
  abuttingKeys: valueList(),
  includedKeys: valueList(),
})
