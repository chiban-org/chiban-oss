import type { CountingPolicy } from '@/features/packs/schema'

const CITATION = 'M.R. Civ. P. 6(a); 1 MRSA §71(12)'

export const ME_COUNTING: CountingPolicy = {
  dayCounting: { citation: CITATION },
  businessDays: { citation: CITATION },
  rollForward: { scope: 'after_filing_windows', citation: CITATION },
  beforeDirection: { move: 'stay', citation: CITATION },
  shortPeriod: { underDays: null, citation: CITATION },
}
