import { feeScheduleBodySchemaFor } from '@/features/fees/feeScheduleBody'
import { activePack } from '@/features/packs/registry'

export * from '@/features/fees/feeScheduleBody'

export const FeeScheduleBodySchema = feeScheduleBodySchemaFor(activePack)
