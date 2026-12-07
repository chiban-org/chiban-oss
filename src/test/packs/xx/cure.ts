import type { HoldKind, PackRule, StatePack } from '@/features/packs/schema'
import { XX_BOARD_APPEAL } from './appealCaseLifecycles'
import { XX_APPEAL_CASES } from './appealLifecycles'
import { XX_RANGE_PENALTY, XX_RANGE_PENALTY_KEY } from './enforcementRules'
import { XX_BP_VALIDITY_KEY } from './eventRules'
import { XX_PACK } from './index'
import {
  appealOfWithText,
  boardAppealHolding,
  ISSUANCE_RULES,
  issuanceLifecycles,
  REFUSING_SUSPENSION,
} from './issuanceAppealHold'
import { withoutBaseSuspension } from './permitSuspension'
import { XX_PERMIT_SUSPENSION } from './suspensionHold'
import { xxPackWith } from './variants'

export const XX_CURE_CLOCK_KEY = 'xx.enf.cure_period'
export const XX_CURE_RULE_KEY = 'xx.enf.cure_notice'
export const XX_CURE_LABEL = 'Cure procedure'
const ENFORCEMENT_ACT = 'https://laws.example/vellmora/enforcement-act'

export const XX_CURE_CLOCK: PackRule = {
  kind: 'clock',
  key: XX_CURE_CLOCK_KEY,
  version: 1,
  label: 'Time to cure a violation',
  citation: { label: 'Vellmora Enforcement Act 6', url: ENFORCEMENT_ACT },
  clockType: 'action_due',
  whose: 'third_party',
  startEvent: 'cure_notice_sent',
  length: { unit: 'days', value: 10 },
  direction: 'after',
  consequence: { kind: 'enforcement_step_opens', text: 'The town may seek a remedy.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

export function xxCureRule(
  remedies: { developmentHold: boolean; civilAction: boolean } = {
    developmentHold: true,
    civilAction: true,
  },
  penaltyRuleKey = 'xx.enf.penalty',
): PackRule {
  return {
    kind: 'cure_notice',
    key: XX_CURE_RULE_KEY,
    version: 1,
    label: XX_CURE_LABEL,
    citation: { label: 'Vellmora Enforcement Act 6', url: ENFORCEMENT_ACT },
    occupant: 'if_applicable',
    method: 'certified_mail_return_receipt',
    cureRuleKey: XX_CURE_CLOCK_KEY,
    penaltyRuleKey,
    remedies,
    overridePolicy: { policy: 'fixed' },
  }
}

export const XX_DEVELOPMENT_HOLD = 'xx.development_hold'

export function xxDevelopmentHoldKind(pausesClocks: string[]): HoldKind {
  return {
    key: XX_DEVELOPMENT_HOLD,
    label: 'Suspended',
    statusLabel: 'Suspended',
    ...(pausesClocks.length === 0 ? {} : { pausesClocks }),
    onPlace: [{ type: 'cancel_open_inspections', reason: 'permit_suspended' }],
    onRelease: [{ type: 'restore_review_period' }],
    admitsAppeals: true,
  }
}

const DEVELOPMENT_HOLD_KIND = xxDevelopmentHoldKind([XX_BP_VALIDITY_KEY])

export function withDevelopmentHolds(pack: StatePack, pausesClocks: string[] = []): StatePack {
  return {
    ...pack,
    manifest: {
      ...pack.manifest,
      roles: {
        ...pack.manifest.roles,
        holds: { ...pack.manifest.roles.holds, enforcementSuspension: XX_DEVELOPMENT_HOLD },
      },
      holdKinds: [...(pack.manifest.holdKinds ?? []), xxDevelopmentHoldKind(pausesClocks)],
    },
  }
}

const CURE_RULES: PackRule[] = [...XX_PACK.manifest.rules, XX_CURE_CLOCK, xxCureRule()]

export const XX_CURE: StatePack = withDevelopmentHolds(
  xxPackWith({
    manifest: { rules: CURE_RULES },
    pack: { ruleAreas: [{ title: 'All rules', rules: CURE_RULES }] },
  }),
)

const RANGE_RULES: PackRule[] = [
  ...XX_PACK.manifest.rules,
  XX_CURE_CLOCK,
  xxCureRule(undefined, XX_RANGE_PENALTY_KEY),
  XX_RANGE_PENALTY,
]

export const XX_CURE_RANGE: StatePack = xxPackWith({
  manifest: { rules: RANGE_RULES },
  pack: { ruleAreas: [{ title: 'All rules', rules: RANGE_RULES }] },
})

const CASE_HOLD_RULES: PackRule[] = [...ISSUANCE_RULES, XX_CURE_CLOCK, xxCureRule()]

export const XX_CURE_CASE_HOLDS: StatePack = xxPackWith({
  roles: { holds: { appealSuspension: null, enforcementSuspension: XX_DEVELOPMENT_HOLD } },
  manifest: {
    ...XX_APPEAL_CASES.manifest,
    rules: CASE_HOLD_RULES,
    lifecycles: issuanceLifecycles(XX_BOARD_APPEAL),
    holdKinds: [...(XX_APPEAL_CASES.manifest.holdKinds ?? []), DEVELOPMENT_HOLD_KIND],
  },
  pack: {
    ruleAreas: [{ title: 'All rules', rules: CASE_HOLD_RULES }],
    appealRoutes: XX_APPEAL_CASES.appealRoutes,
  },
})

export const XX_CURE_BOTH_HOLDS: StatePack = xxPackWith({
  roles: {
    holds: { appealSuspension: XX_PERMIT_SUSPENSION, enforcementSuspension: XX_DEVELOPMENT_HOLD },
  },
  manifest: {
    ...XX_APPEAL_CASES.manifest,
    rules: CASE_HOLD_RULES,
    lifecycles: issuanceLifecycles(
      boardAppealHolding({ holdKind: XX_PERMIT_SUSPENSION, oneHoldAtATime: true }),
    ),
    linkKinds: appealOfWithText(),
    holdKinds: [
      ...withoutBaseSuspension(XX_APPEAL_CASES.manifest.holdKinds ?? []),
      DEVELOPMENT_HOLD_KIND,
      REFUSING_SUSPENSION,
    ],
  },
  pack: {
    ruleAreas: [{ title: 'All rules', rules: CASE_HOLD_RULES }],
    appealRoutes: XX_APPEAL_CASES.appealRoutes,
  },
})
