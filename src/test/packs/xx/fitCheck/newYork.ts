import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { LinkKind, ProceedingClassification, StatePack } from '@/features/packs/schema'
import { XX_PACK } from '../index'
import { XX_SITE_REVIEW, XX_SR_TYPE } from '../lifecycle'
import { xxPackWith } from '../variants'
import { XX_NY_MEMBER, XX_NY_MEMBER_KEY, XX_NY_PROJECT } from './newYorkLifecycle'
import { XX_NY_EVENTS, XX_NY_RULES, XX_NY_SEQRA_COMPLETE } from './newYorkRules'

export { XX_NY_DECISION, XX_NY_SEQRA_COMPLETE } from './newYorkRules'

export const XX_NY_SITE_PLAN_CLASSIFICATION = 'xx.ny_site_plan'
export const XX_NY_SPECIAL_USE_CLASSIFICATION = 'xx.ny_special_use'
export const XX_NY_PROJECT_MEMBER = 'xx.ny_project_member'

function memberClassification(key: string, label: string): ProceedingClassification {
  return {
    ...XX_SITE_REVIEW,
    key,
    label,
    mandatoryRuleKeys: XX_NY_RULES.map((r) => r.key),
    lifecycleKey: XX_NY_MEMBER_KEY,
  }
}

const CLASSIFICATIONS = [
  memberClassification(XX_NY_SITE_PLAN_CLASSIFICATION, 'Site plan'),
  memberClassification(XX_NY_SPECIAL_USE_CLASSIFICATION, 'Special use permit'),
]

function memberType(typeKey: string, classification: ProceedingClassification) {
  return {
    ...XX_SR_TYPE,
    key: typeKey,
    label: classification.label,
    prefix: typeKey,
    classification: classification.key,
    bindings: classification.mandatoryRuleKeys,
  } satisfies ApplicationTypeBody
}

export const XX_NY_TYPES: ApplicationTypeBody[] = [
  memberType('SP', CLASSIFICATIONS[0] as ProceedingClassification),
  memberType('SU', CLASSIFICATIONS[1] as ProceedingClassification),
]

const PROJECT_MEMBER: LinkKind = {
  key: XX_NY_PROJECT_MEMBER,
  label: 'Reviewed together',
  shape: 'project',
  from: 'project_case',
  to: 'application',
  delivers: {
    events: [XX_NY_SEQRA_COMPLETE],
    to: { caseKinds: ['application'], classifications: CLASSIFICATIONS.map((c) => c.key) },
  },
}

const base = XX_PACK.manifest
const RULES = [...base.rules, ...XX_NY_RULES]

export const XX_NY_PACK: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: [...base.classifications, ...CLASSIFICATIONS],
    lifecycles: [...(base.lifecycles ?? []), XX_NY_MEMBER, XX_NY_PROJECT],
    linkKinds: [...(base.linkKinds ?? []), PROJECT_MEMBER],
    events: [...(base.events ?? []), ...XX_NY_EVENTS],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
