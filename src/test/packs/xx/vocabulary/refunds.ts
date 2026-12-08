import type { ClockRule, Lifecycle, PackManifest, StatePack } from '@/features/packs/schema'
import type { RefundRule } from '@/features/packs/schema/vocabulary/refunds'
import { XX_LIFECYCLE, XX_SITE_REVIEW, XX_SR_CLASSIFICATION_KEY } from '@/test/packs/xx/lifecycle'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import {
  mapTransition,
  withSwitchDefault,
  xxLifecycleWith,
} from '@/test/packs/xx/lifecycleVariants'

export const XX_REFUND_CITATION = {
  label: 'Vellmora Permit Act 30',
  url: 'https://laws.example/vellmora/permit-act',
}
export const XX_FEES_BAR_CITATION = {
  label: 'Vellmora Permit Act 31',
  url: 'https://laws.example/vellmora/permit-act',
}

export const XX_LATE_REVIEW = 'xx.late_review'
export const XX_FEE_BAR_KEY = 'xx.sr.fee_bar'
export const XX_INTAKE_LINE = 'application'

export function lateReviewRefund(when: RefundRule['when']): RefundRule {
  return {
    key: XX_LATE_REVIEW,
    label: 'Refund for a late review',
    clocks: [XX_SR_DECISION_KEY],
    lines: [XX_INTAKE_LINE],
    amount: { percent: 5000 },
    when,
    citation: XX_REFUND_CITATION,
  }
}

const SILENCE_OFF = withSwitchDefault('xx.silence_grants', false)

export function xxRefundPack(
  when: RefundRule['when'],
  manifest: Partial<PackManifest> = {},
): StatePack {
  return xxLifecycleWith((l) => l, {
    ...SILENCE_OFF,
    refunds: [lateReviewRefund(when)],
    ...manifest,
  })
}

const FEE_BAR_RULE: ClockRule = {
  kind: 'clock',
  version: 1,
  key: XX_FEE_BAR_KEY,
  label: 'Time to act before fees are barred',
  citation: XX_FEES_BAR_CITATION,
  direction: 'after',
  waivable: false,
  overridePolicy: { policy: 'fixed' },
  clockType: 'action_due',
  whose: 'board',
  startEvent: 'xx.review_opened',
  length: { unit: 'days', value: 30 },
  consequence: {
    kind: 'fees_barred',
    text: 'If the board does not act in time, the town may not charge its approval fees.',
  },
  extension: { allowed: false, note: 'The act provides no extension.' },
  satisfiedBy: ['decided'],
}

export function xxFeesBarredPack(): StatePack {
  const base = XX_LIFECYCLE.manifest
  return xxLifecycleWith((l) => l, {
    ...SILENCE_OFF,
    rules: [...base.rules, FEE_BAR_RULE],
    classifications: base.classifications.map((c) =>
      c.key === XX_SR_CLASSIFICATION_KEY
        ? { ...c, mandatoryRuleKeys: [...XX_SITE_REVIEW.mandatoryRuleKeys, XX_FEE_BAR_KEY] }
        : c,
    ),
  })
}

export function xxRefundOnAbandonPack(): StatePack {
  return xxLifecycleWith(
    mapTransition('abandon', {
      actors: ['applicant', 'official'],
      effects: [{ type: 'refund_fee', refund: XX_LATE_REVIEW }],
    }),
    { ...SILENCE_OFF, refunds: [lateReviewRefund('met_late')] },
  )
}

export function xxRefundByDecisionFormPack(): StatePack {
  return xxLifecycleWith(
    mapTransition('decide', {
      purpose: 'decide',
      to: { approved: 'land_board_granted', denied: 'turned_down' },
      action: { type: 'body_vote', outcomes: ['approved', 'denied'] },
    }),
    { ...SILENCE_OFF, refunds: [lateReviewRefund('met_late')] },
  )
}

export function xxRateRefundPack(): StatePack {
  return xxLifecycleWith((l) => l, {
    ...SILENCE_OFF,
    refunds: [
      {
        ...lateReviewRefund('elapsed_while_open'),
        amount: { perLateUnit: { unit: 'days', bps: 1000 } },
      },
    ],
  })
}

const GRANTED_OPEN = 'granted_record_pending'

function grantLeavesCaseOpen(l: Lifecycle): Lifecycle {
  const decide = mapTransition('decide', { to: { grant: GRANTED_OPEN, deny: 'turned_down' } })(l)
  return {
    ...decide,
    states: [
      ...decide.states,
      { key: GRANTED_OPEN, label: 'Granted, record pending', category: 'decided' },
    ],
    transitions: [
      ...decide.transitions,
      {
        key: 'record_grant',
        label: 'Record the grant',
        from: GRANTED_OPEN,
        to: 'land_board_granted',
        action: { type: 'staff_action' },
        actors: ['land_board'],
        citation: XX_REFUND_CITATION,
      },
    ],
  }
}

export function xxElapsedRefundDecidedOpenPack(): StatePack {
  return xxLifecycleWith(grantLeavesCaseOpen, {
    ...SILENCE_OFF,
    refunds: [lateReviewRefund('elapsed_while_open')],
  })
}

export function xxMixedUnitRefundPack(): StatePack {
  return xxLifecycleWith((l) => l, {
    ...SILENCE_OFF,
    refunds: [
      {
        ...lateReviewRefund('met_late'),
        amount: {
          greaterOf: [
            { perLateUnit: { unit: 'days', bps: 100 } },
            { perLateUnit: { unit: 'business_days', bps: 200 } },
          ],
        },
      },
    ],
  })
}

export const XX_SECOND_REFUND = 'xx.late_review_second'

export function xxTwoRefundsOnOneLinePack(): StatePack {
  const threeQuarters = { ...lateReviewRefund('met_late'), amount: { percent: 7500 } }
  return xxLifecycleWith((l) => l, {
    ...SILENCE_OFF,
    refunds: [
      threeQuarters,
      { ...threeQuarters, key: XX_SECOND_REFUND, label: 'Second refund for a late review' },
    ],
  })
}
