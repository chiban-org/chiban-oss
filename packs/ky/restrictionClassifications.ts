import type { LandUseRestriction } from '@/features/packs/schema'
import { KY_PLAT_RECORDED } from './determinations'
import { KY_CERTIFICATE_KEY, KY_MAP_UPDATE_KEY } from './rules/followUps'
import { KY_REVIEW_KEY, KY_REVIEW_NOTICE_KEY } from './rules/permitReview'

export interface RestrictionDeclaration {
  landUseRestriction: LandUseRestriction
  ruleKeys: readonly string[]
  restrictionExemptDetermination?: string
}

const ON_APPROVAL: RestrictionDeclaration = {
  landUseRestriction: 'on_approval',
  ruleKeys: [KY_CERTIFICATE_KEY],
}

export const KY_RESTRICTION_CLASSIFICATIONS: Readonly<Record<string, RestrictionDeclaration>> = {
  'ky.map_amendment': {
    landUseRestriction: 'on_conditions',
    ruleKeys: [KY_CERTIFICATE_KEY, KY_MAP_UPDATE_KEY],
  },
  'ky.boa_variance': ON_APPROVAL,
  'ky.boa_conditional_use': ON_APPROVAL,
  'ky.plat_preliminary': { ...ON_APPROVAL, restrictionExemptDetermination: KY_PLAT_RECORDED },
}

export const KY_PERMIT_REVIEW_KEYS: readonly string[] = [KY_REVIEW_KEY, KY_REVIEW_NOTICE_KEY]
