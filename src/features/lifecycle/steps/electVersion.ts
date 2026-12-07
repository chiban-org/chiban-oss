import { z } from 'zod'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { SETTING_KINDS } from '@/features/packs/schema/vesting'
import { civilDateField, dateField, NO_REFS, uuidSchema } from './fields'
import { STEP_PARAMS } from './params'
import type { StepTypeDef } from './types'

const ChoiceSchema = z.strictObject({
  setting_kind: z.enum(SETTING_KINDS),
  vesting_record_id: uuidSchema.optional(),
  config_version_id: uuidSchema.optional(),
})

export const ELECT_VERSION: StepTypeDef = {
  paramsSchema: STEP_PARAMS.elect_version,
  payloadSchema: () =>
    z.strictObject({ elected_on: civilDateField, choices: z.array(ChoiceSchema).min(1) }),
  outcomes: () => null,
  capability: 'application.manage',
  fields: () => [dateField('elected_on', 'Date of the election')],
  dateKey: 'elected_on',
  refs: () => NO_REFS,
  problem() {
    return Promise.reject(new AppError(ErrorIds.DB_INVARIANT, 'not built: elect_version'))
  },
}
