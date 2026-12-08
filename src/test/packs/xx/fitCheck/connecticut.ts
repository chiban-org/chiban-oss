import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { ProceedingClassification, StatePack } from '@/features/packs/schema'
import { XX_PACK } from '../index'
import { XX_SITE_REVIEW, XX_SR_TYPE } from '../lifecycle'
import { xxPackWith } from '../variants'
import {
  XX_CT_WETLANDS_LIFECYCLE,
  XX_CT_WETLANDS_LINK_KIND,
  XX_CT_ZONING_LIFECYCLE,
} from './connecticutLifecycle'
import { XX_CT_EVENTS, XX_CT_POOLS, XX_CT_RULES } from './connecticutRules'

export { XX_CT_WETLANDS_LINK } from './connecticutRules'

export const XX_CT_ZONING_CLASSIFICATION_KEY = 'xx.ct_zoning'
export const XX_CT_WETLANDS_CLASSIFICATION_KEY = 'xx.ct_wetlands'
export const XX_CT_ZONING_TYPE_KEY = 'CTZ'
export const XX_CT_WETLANDS_TYPE_KEY = 'CTW'

const ZONING: ProceedingClassification = {
  ...XX_SITE_REVIEW,
  key: XX_CT_ZONING_CLASSIFICATION_KEY,
  label: 'Zoning application',
  mandatoryRuleKeys: XX_CT_RULES.map((r) => r.key),
  lifecycleKey: XX_CT_ZONING_LIFECYCLE.key,
}

const WETLANDS: ProceedingClassification = {
  ...XX_SITE_REVIEW,
  key: XX_CT_WETLANDS_CLASSIFICATION_KEY,
  label: 'Inland wetlands application',
  mandatoryRuleKeys: [],
  boardKind: 'review_panel',
  lifecycleKey: XX_CT_WETLANDS_LIFECYCLE.key,
}

function typeOf(
  key: string,
  label: string,
  classification: ProceedingClassification,
): ApplicationTypeBody {
  return {
    ...XX_SR_TYPE,
    key,
    label,
    prefix: key,
    classification: classification.key,
    bindings: classification.mandatoryRuleKeys,
  }
}

export const XX_CT_ZONING_TYPE = typeOf(XX_CT_ZONING_TYPE_KEY, 'Zoning application', ZONING)
export const XX_CT_WETLANDS_TYPE = typeOf(
  XX_CT_WETLANDS_TYPE_KEY,
  'Inland wetlands application',
  WETLANDS,
)

const ALL_RULES = [...XX_PACK.manifest.rules, ...XX_CT_RULES]

export const XX_CT_PACK: StatePack = xxPackWith({
  manifest: {
    rules: ALL_RULES,
    classifications: [...XX_PACK.manifest.classifications, ZONING, WETLANDS],
    lifecycles: [
      ...(XX_PACK.manifest.lifecycles ?? []),
      XX_CT_ZONING_LIFECYCLE,
      XX_CT_WETLANDS_LIFECYCLE,
    ],
    events: [...(XX_PACK.manifest.events ?? []), ...XX_CT_EVENTS],
    linkKinds: [...(XX_PACK.manifest.linkKinds ?? []), XX_CT_WETLANDS_LINK_KIND],
    extensionPools: XX_CT_POOLS,
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: ALL_RULES }] },
})
