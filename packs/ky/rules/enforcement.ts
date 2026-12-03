import type { PackRule } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'

export const KY_PENALTY_KEY = 'ky.enf.penalty'

export const KY_ENFORCEMENT_RULES: PackRule[] = [
  {
    kind: 'civil_penalty',
    key: KY_PENALTY_KEY,
    version: 1,
    label: 'Fine for a zoning violation',
    citation: { label: 'KRS 100.991(1)', url: krs(KY_STATUTE_IDS.krs100991) },
    model: 'range_daily',
    categories: [
      {
        key: 'zoning_violation',
        label: 'Violation of the zoning regulations, each day a separate offense',
        minCentsPerDay: 1000,
        maxCentsPerDay: 50000,
      },
    ],
    aggravations: [],
    accrual: null,
    imposedBy: 'court',
    overridePolicy: { policy: 'fixed' },
  },
]
