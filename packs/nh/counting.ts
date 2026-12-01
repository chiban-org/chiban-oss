import type { CountingPolicy } from '@/features/packs/schema'

export const NH_COUNTING: CountingPolicy = {
  dayCounting: { citation: 'RSA 21:35 I' },
  businessDays: { citation: 'RSA 21:35 II' },
  rollForward: { scope: 'after_filing_windows', citation: 'RSA 21:35 II' },
  beforeDirection: { move: 'stay', citation: 'RSA 21:35 I' },
  shortPeriod: { underDays: null, citation: 'RSA 21:35 I' },
}
