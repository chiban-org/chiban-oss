import type {
  HoldKind,
  Lifecycle,
  LifecycleTransition,
  LinkKind,
  PackRule,
  StatePack,
} from '@/features/packs/schema'
import type { OnlyWhen } from '@/features/packs/schema/factConditions'
import { XX_BOARD_APPEAL } from './appealCaseLifecycles'
import { XX_APPEAL_CASES, XX_APPEAL_OF } from './appealLifecycles'
import { XX_BP_VALIDITY } from './eventRules'
import { XX_PERMIT_KEY } from './permitLifecycle'
import { withoutBaseSuspension } from './permitSuspension'
import {
  XX_PERMIT_SUSPENSION,
  XX_PERMIT_SUSPENSION_KIND,
  XX_SUSPENSION_HOLD_PACK,
} from './suspensionHold'
import { xxPackWith } from './variants'

type Effect = NonNullable<LifecycleTransition['effects']>[number]

export const XX_APPEAL_SUSPENSION_RULE = 'xx.appeal.suspension'
export const XX_APPEAL_OPEN_TEXT = 'Suspended by appeal (xx). Resolve the appeal first.'
export const XX_ISSUANCE_TYPE = 'BPA'

const UNDECIDED: OnlyWhen = {
  fact: 'linked',
  link: XX_APPEAL_OF,
  quantifier: 'none',
  match: { inCategory: ['intake', 'open', 'decided'] },
}

const PARENT_ACTIVE: OnlyWhen = { fact: 'category', in: ['active'] }

export interface AppealHolding {
  holdKind: string
  oneHoldAtATime: boolean
}

function suspendsWhen({ holdKind, oneHoldAtATime }: AppealHolding): OnlyWhen {
  return [
    { fact: 'bound', rule: XX_APPEAL_SUSPENSION_RULE },
    ...(oneHoldAtATime ? [{ fact: 'hold' as const, kind: holdKind, active: false }] : []),
    PARENT_ACTIVE,
  ] as OnlyWhen
}

function parentEffects(key: string, holding: AppealHolding): Effect[] {
  const link = XX_APPEAL_OF
  const release: Effect = {
    type: 'resume_parent',
    holdKind: holding.holdKind,
    link,
    ifActive: true,
  }
  if (key === 'file') {
    return [
      {
        type: 'suspend_parent',
        holdKind: holding.holdKind,
        link,
        parentWhen: suspendsWhen(holding),
      },
    ]
  }
  if (key === 'uphold_permit' || key === 'withdraw') return [release]
  if (key !== 'revoke_permit') return []
  return [
    {
      type: 'reverse_parent',
      link,
      transitions: ['issue', 'issue_at_counter'],
      transition: 'revoke',
      kindInput: { closureReason: 'revoked_on_appeal' },
      parentWhen: PARENT_ACTIVE,
    },
  ]
}

export function boardAppealHolding(holding: AppealHolding): Lifecycle {
  return {
    ...XX_BOARD_APPEAL,
    transitions: XX_BOARD_APPEAL.transitions.map((t) => {
      const added = parentEffects(t.key, holding)
      return added.length === 0 ? t : { ...t, effects: [...(t.effects ?? []), ...added] }
    }),
  }
}

const STAFF_HOLD_MOVES = new Set(['suspend_by_hold', 'lift_suspension'])

function permitGuarded(lifecycle: Lifecycle): Lifecycle {
  return {
    ...lifecycle,
    transitions: lifecycle.transitions
      .filter((t) => !STAFF_HOLD_MOVES.has(t.key))
      .map((t) => (t.purpose === 'close' ? { ...t, when: UNDECIDED } : t)),
  }
}

const holdPermit = (XX_SUSPENSION_HOLD_PACK.manifest.lifecycles ?? []).find(
  (l) => l.key === XX_PERMIT_KEY,
)

export function issuanceLifecycles(board: Lifecycle): Lifecycle[] {
  return (XX_APPEAL_CASES.manifest.lifecycles ?? []).map((l) => {
    if (l.key === XX_PERMIT_KEY && holdPermit !== undefined) return permitGuarded(holdPermit)
    return l.key === XX_BOARD_APPEAL.key ? board : l
  })
}

export function appealOfWithText(): LinkKind[] {
  return (XX_APPEAL_CASES.manifest.linkKinds ?? []).map((k) =>
    k.key === XX_APPEAL_OF ? { ...k, unmetText: XX_APPEAL_OPEN_TEXT } : k,
  )
}

export const ISSUANCE_RULES: PackRule[] = [...XX_APPEAL_CASES.manifest.rules, XX_BP_VALIDITY]

export const REFUSING_SUSPENSION: HoldKind = { ...XX_PERMIT_SUSPENSION_KIND, admitsAppeals: false }

export const XX_ISSUANCE_HOLD: StatePack = xxPackWith({
  roles: { holds: { appealSuspension: XX_PERMIT_SUSPENSION, enforcementSuspension: null } },
  manifest: {
    ...XX_APPEAL_CASES.manifest,
    rules: ISSUANCE_RULES,
    lifecycles: issuanceLifecycles(
      boardAppealHolding({ holdKind: XX_PERMIT_SUSPENSION, oneHoldAtATime: true }),
    ),
    linkKinds: appealOfWithText(),
    holdKinds: [
      ...withoutBaseSuspension(XX_APPEAL_CASES.manifest.holdKinds ?? []),
      REFUSING_SUSPENSION,
    ],
  },
  pack: {
    ruleAreas: [{ title: 'All rules', rules: ISSUANCE_RULES }],
    appealRoutes: XX_APPEAL_CASES.appealRoutes,
  },
})
