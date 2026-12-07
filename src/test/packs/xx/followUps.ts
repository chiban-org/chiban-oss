import type {
  AppealRoute,
  ClockRule,
  PackRule,
  ProceedingClassification,
  RestrictionFee,
  StatePack,
} from '@/features/packs/schema'
import { XX_PACK } from './index'
import { courtWindow } from './projectFinality'
import { routeOnCase, withRouteLifecycles } from './routeCases'
import { xxPackWith } from './variants'

const LAND_ACT = 'https://laws.example/vellmora/land-act'

export const XX_CERTIFICATE_KEY = 'xx.follow.certificate'
export const XX_MAP_UPDATE_KEY = 'xx.follow.map_update'
export const XX_REZONING_KEY = 'xx.board_rezoning'

export const XX_RESTRICTION_FEE: RestrictionFee = {
  filingFeeCode: 'clerk_filing',
  completionFeeCode: 'clerk_completion',
  completionMaxCents: 1050,
  citation: { label: 'Vellmora Land Act 9(2)', url: LAND_ACT },
}

function followUpRule(key: string, label: string, onlyWhen: ClockRule['onlyWhen']): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: { label: 'Vellmora Land Act 9', url: LAND_ACT },
    clockType: 'action_due',
    whose: 'board',
    startEvent: 'final_action_taken',
    length: { unit: 'days', value: 30 },
    direction: 'after',
    consequence: {
      kind: 'none_stated',
      text: 'A late filing affects neither the restriction nor any appeal period.',
    },
    extension: { allowed: false, note: 'The act provides no extension.' },
    waivable: false,
    cancelledBy: 'final_action_taken',
    onlyWhen,
    overridePolicy: { policy: 'fixed' },
  }
}

export const XX_CERTIFICATE_RULE = followUpRule(
  XX_CERTIFICATE_KEY,
  'File the land use restriction certificate',
  { fact: 'restrictionImposed', is: true },
)

export const XX_MAP_UPDATE_RULE = followUpRule(XX_MAP_UPDATE_KEY, 'Update the official map', {
  fact: 'outcome',
  in: ['approved', 'approved_with_conditions'],
})

export const XX_DECISION_WINDOW = courtWindow(
  'xx.appeal.after_decision',
  'Court appeal after the decision',
  30,
  { startEvent: 'board_vote' },
)

const DECISION_ROUTE: AppealRoute = routeOnCase({
  key: 'xx.followUps.1',
  label: 'Vellmora Permit Act 22',
  from: { node: 'appeals_decision' },
  node: 'court_petition',
  windowRuleKey: XX_DECISION_WINDOW.key,
  citation: { label: 'Vellmora Permit Act 22', url: 'https://laws.example/vellmora/permit-act' },
})

const FOLLOW_UP_RULES: PackRule[] = [
  ...XX_PACK.manifest.rules,
  XX_CERTIFICATE_RULE,
  XX_MAP_UPDATE_RULE,
  XX_DECISION_WINDOW,
]

function variance(): ProceedingClassification {
  const found = XX_PACK.manifest.classifications.find((c) => c.key === 'xx.board_variance')
  if (found === undefined) throw new TypeError('xx.board_variance is missing')
  return found
}

const RESTRICTED_VARIANCE: ProceedingClassification = {
  ...variance(),
  landUseRestriction: 'on_approval',
  mandatoryRuleKeys: [...variance().mandatoryRuleKeys, XX_DECISION_WINDOW.key, XX_CERTIFICATE_KEY],
}

const REZONING: ProceedingClassification = {
  ...variance(),
  key: XX_REZONING_KEY,
  label: 'Rezoning',
  landUseRestriction: 'on_conditions',
  mandatoryRuleKeys: [
    ...variance().mandatoryRuleKeys,
    XX_DECISION_WINDOW.key,
    XX_CERTIFICATE_KEY,
    XX_MAP_UPDATE_KEY,
  ],
}

const FOLLOW_UP_CLASSIFICATIONS: ProceedingClassification[] = [
  ...XX_PACK.manifest.classifications.map((c) =>
    c.key === 'xx.board_variance' ? RESTRICTED_VARIANCE : c,
  ),
  REZONING,
]

export const XX_FOLLOW_UPS: StatePack = withRouteLifecycles(
  xxPackWith({
    roles: {
      rules: { restrictionCertificate: XX_CERTIFICATE_KEY, officialMapUpdate: XX_MAP_UPDATE_KEY },
    },
    manifest: { rules: FOLLOW_UP_RULES, classifications: FOLLOW_UP_CLASSIFICATIONS },
    pack: {
      restrictionFee: XX_RESTRICTION_FEE,
      ruleAreas: [{ title: 'All rules', rules: FOLLOW_UP_RULES }],
      appealRoutes: [DECISION_ROUTE],
    },
  }),
)

const FOLLOW_UP_KEYS = new Set([XX_CERTIFICATE_KEY, XX_MAP_UPDATE_KEY])

export const XX_FOLLOW_UPS_WITHOUT_ROLES: StatePack = withRouteLifecycles(
  xxPackWith({
    roles: { rules: { restrictionCertificate: null, officialMapUpdate: null } },
    manifest: {
      rules: FOLLOW_UP_RULES,
      classifications: FOLLOW_UP_CLASSIFICATIONS.map((c) => ({
        ...c,
        mandatoryRuleKeys: c.mandatoryRuleKeys.filter((k) => !FOLLOW_UP_KEYS.has(k)),
      })),
    },
    pack: {
      ruleAreas: [{ title: 'All rules', rules: FOLLOW_UP_RULES }],
      appealRoutes: [DECISION_ROUTE],
    },
  }),
)

export const XX_EXEMPTING_DETERMINATION = 'xx.wetland_buffer'

export const XX_FOLLOW_UPS_RECORDED_EXEMPT: StatePack = withRouteLifecycles(
  xxPackWith({
    roles: {
      rules: { restrictionCertificate: XX_CERTIFICATE_KEY, officialMapUpdate: XX_MAP_UPDATE_KEY },
    },
    manifest: {
      rules: FOLLOW_UP_RULES,
      classifications: FOLLOW_UP_CLASSIFICATIONS.map((c) =>
        c.key === XX_REZONING_KEY
          ? { ...c, restrictionExemptDetermination: XX_EXEMPTING_DETERMINATION }
          : c,
      ),
    },
    pack: {
      restrictionFee: XX_RESTRICTION_FEE,
      ruleAreas: [{ title: 'All rules', rules: FOLLOW_UP_RULES }],
      appealRoutes: [DECISION_ROUTE],
    },
  }),
)
