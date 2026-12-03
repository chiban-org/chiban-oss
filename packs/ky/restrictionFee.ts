import type { FeeScheduleBody } from '@/features/fees/feeSchema'
import type { RestrictionFee } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from './urls'

export const KY_RESTRICTION_FEE: RestrictionFee = {
  filingFeeCode: 'clerk_restriction_filing',
  completionFeeCode: 'clerk_restriction_completion',
  completionMaxCents: 1050,
  citation: { label: 'KRS 100.3681(2)', url: krs(KY_STATUTE_IDS.krs1003681) },
}

export const KY_RESTRICTION_FEE_LINES: FeeScheduleBody['lines'] = [
  {
    code: 'clerk_restriction_filing',
    label: "County clerk's filing fee for the land use restriction certificate",
    due: 'at_intake',
    expr: { op: 'flat', cents: 0 },
    townSets: true,
  },
  {
    code: 'clerk_restriction_completion',
    label: 'Charge for completing the land use restriction certificate',
    due: 'at_intake',
    expr: { op: 'flat', cents: 0 },
    townSets: true,
  },
]
