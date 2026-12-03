import type { CountingPolicy } from '@/features/packs/schema'

const PERIOD = 'KRS 446.030(1)(a)'

export const KY_COUNTING: CountingPolicy = {
  dayCounting: { citation: PERIOD },
  businessDays: { citation: `${PERIOD}; KRS 61.880(1)` },
  rollForward: { scope: 'every_after_period', citation: PERIOD },
  beforeDirection: { move: 'later', recommendEarlier: true, citation: 'KRS 446.030(1)(b)' },
  shortPeriod: { underDays: 7, citation: PERIOD },
  officeClosures: { intermediate: 'count', citation: PERIOD },
}
