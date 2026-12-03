import { KY_PACK_MANIFEST } from '@packs/ky/manifest'
import { KY_FOLLOW_UP_RULES } from '@packs/ky/rules/followUps'
import { KY_PERMIT_REVIEW_RULES } from '@packs/ky/rules/permitReview'
import type { RuleArea } from '@/features/packs/schema'

const SPECIFIC_AREAS: RuleArea[] = [
  { title: 'Land use restriction certificates and map updates', rules: KY_FOLLOW_UP_RULES },
  { title: 'Conditional use permit review', rules: KY_PERMIT_REVIEW_RULES },
]

const SPECIFIC_KEYS = new Set(SPECIFIC_AREAS.flatMap((area) => area.rules.map((r) => r.key)))

export const KY_RULE_AREAS: readonly RuleArea[] = [
  { title: 'All rules', rules: KY_PACK_MANIFEST.rules.filter((r) => !SPECIFIC_KEYS.has(r.key)) },
  ...SPECIFIC_AREAS,
]
