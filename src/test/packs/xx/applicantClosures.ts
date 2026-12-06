import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_APP_LIFECYCLES } from './appLifecycles'
import { XX_PERMIT_KEY } from './permitLifecycle'
import { xxPackWith } from './variants'

export const XX_REFUND_SWITCH = 'xx.refund_withdrawals'
const BEFORE_DECISION = ['submitted', 'under_review', 'decided']

const ABANDON: LifecycleTransition = {
  key: 'abandon_by_applicant',
  label: 'Abandon',
  from: BEFORE_DECISION,
  to: 'withdrawn',
  action: { type: 'staff_action' },
  actors: ['applicant'],
}

const REFUND_WITHDRAWAL: LifecycleTransition = {
  key: 'withdraw_with_refund',
  label: 'Withdraw with a refund',
  from: BEFORE_DECISION,
  to: 'withdrawn',
  action: { type: 'staff_action' },
  actors: ['applicant'],
  requiresSwitch: XX_REFUND_SWITCH,
}

function undeclaredWithdrawal(t: LifecycleTransition): LifecycleTransition {
  if (t.purpose !== 'withdraw') return t
  const { purpose: _, ...rest } = t
  return rest
}

function permitWithApplicantMovesFirst(
  first: LifecycleTransition[],
  withdrawals: 'declared' | 'undeclared',
): StatePack {
  const manifest = XX_APP_LIFECYCLES.manifest
  return xxPackWith({
    manifest: {
      ...manifest,
      lifecycles: (manifest.lifecycles ?? []).map((l) =>
        l.key === XX_PERMIT_KEY
          ? {
              ...l,
              transitions: [
                ...first,
                ...(withdrawals === 'declared'
                  ? l.transitions
                  : l.transitions.map(undeclaredWithdrawal)),
              ],
            }
          : l,
      ),
      switches: [
        ...(manifest.switches ?? []),
        { key: XX_REFUND_SWITCH, label: 'Refund on withdrawal', default: false },
      ],
    },
  })
}

export const XX_ABANDON_FIRST = permitWithApplicantMovesFirst([ABANDON], 'declared')
export const XX_SWITCHED_WITHDRAWAL_FIRST = permitWithApplicantMovesFirst(
  [REFUND_WITHDRAWAL],
  'undeclared',
)
