import { AppError, ErrorIds } from '@/constants/errorIds'
import type { ClockRule } from '@/features/packs/schema'
import { XX_PACK_MANIFEST } from './manifest'

const LEAD_KEY = 'xx.zba.notice_lead'

function leadRule(): ClockRule {
  const rule = XX_PACK_MANIFEST.rules.find((r) => r.key === LEAD_KEY)
  if (rule?.kind !== 'clock')
    throw new AppError(ErrorIds.DB_INVARIANT, 'the lead clock is missing', { key: LEAD_KEY })
  return rule
}

export const XX_CONTINUOUS: ClockRule = {
  ...leadRule(),
  length: { unit: 'days', value: 14 },
  continuous: true,
  overridePolicy: { policy: 'fixed' },
}
