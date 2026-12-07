import type { AppealRoute, HoldKind, StatePack } from '@/features/packs/schema'
import { XX_APPEAL_CASES, XX_APPEAL_OF } from './appealLifecycles'
import { XX_BP_VALIDITY_KEY } from './eventRules'
import {
  appealOfWithText,
  boardAppealHolding,
  ISSUANCE_RULES,
  issuanceLifecycles,
} from './issuanceAppealHold'
import { xxPackWith } from './variants'

const VT_4465 = {
  label: '24 V.S.A. § 4465(a)',
  url: 'https://legislature.vermont.gov/statutes/section/24/117/04465',
}

export const XX_APPEAL_STAY = 'xx.appeal_stay'
export const XX_EXERCISE_GROUP = 'xx.exercise'
export const XX_VT_ROUTE = 'xx.vt_appeal'

const STAY: HoldKind = {
  key: XX_APPEAL_STAY,
  label: 'Stayed pending appeal',
  statusLabel: 'Stayed pending appeal',
  pausesClockGroups: [XX_EXERCISE_GROUP],
  onPlace: [{ type: 'cancel_open_inspections', reason: 'permit_suspended' }],
  onRelease: [{ type: 'restore_review_period' }],
  admitsAppeals: true,
  citation: VT_4465,
}

const VT_ROUTE: AppealRoute = {
  key: XX_VT_ROUTE,
  label: 'Appeal of a permit to the board',
  from: { transitions: ['issue', 'issue_at_counter'] },
  lifecycle: 'xx.board_appeal',
  linkKind: XX_APPEAL_OF,
  openWith: 'file',
  node: null,
  windowRuleKey: null,
  admittedWhileHeld: true,
  citation: VT_4465,
}

export const XX_VT_APPEALS: StatePack = xxPackWith({
  roles: { holds: { appealSuspension: XX_APPEAL_STAY, enforcementSuspension: null } },
  manifest: {
    ...XX_APPEAL_CASES.manifest,
    rules: ISSUANCE_RULES,
    clockGroups: [
      { key: XX_EXERCISE_GROUP, label: 'Permit exercise', rules: [XX_BP_VALIDITY_KEY] },
    ],
    lifecycles: issuanceLifecycles(
      boardAppealHolding({ holdKind: XX_APPEAL_STAY, oneHoldAtATime: false }),
    ),
    linkKinds: appealOfWithText(),
    holdKinds: [...(XX_APPEAL_CASES.manifest.holdKinds ?? []), STAY],
  },
  pack: {
    ruleAreas: [{ title: 'All rules', rules: ISSUANCE_RULES }],
    appealRoutes: [
      ...XX_APPEAL_CASES.appealRoutes.filter((r) => r.key !== 'xx.issuance_appeal'),
      VT_ROUTE,
    ],
  },
})
