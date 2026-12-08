import { z } from 'zod'
import { civilDate, recordId, requiredText } from '@/features/input/schemas'
import { valueList } from '../../boards/formFields'

export const ASSIGN_AREA_FORM = z.object({
  parcelId: recordId('a parcel'),
  areaKind: requiredText('an area', { max: 100 }),
  validFrom: civilDate('the first day the parcel is in the area'),
  splitAreas: valueList(),
})
