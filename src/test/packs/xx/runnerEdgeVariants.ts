import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import type { OperationOfLawSpec } from '@/features/packs/schema/lifecycle'
import { XX_REVIEW_PROCESS } from './lifecycle'
import { mapState, mapTransition, REQUEST_GRANT, xxLifecycleWith } from './lifecycleVariants'

function silenceSpec(): OperationOfLawSpec {
  const spec = XX_REVIEW_PROCESS.transitions.find(
    (t) => t.key === 'grant_by_silence',
  )?.operationOfLaw
  if (spec === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'xx has no grant by silence')
  return spec
}

const SILENCE = silenceSpec()

function adding(...extra: LifecycleTransition[]): (l: Lifecycle) => Lifecycle {
  return (l) => ({ ...l, transitions: [...l.transitions, ...extra] })
}

export const UNMAPPED_STATE_NAME = xxLifecycleWith((l) =>
  mapTransition('abandon', { to: 'unmapped' })(mapState('abandoned', { key: 'unmapped' })(l)),
)

function dropping(stateKey: string): (l: Lifecycle) => Lifecycle {
  return (l) => ({ ...l, states: l.states.filter((s) => s.key !== stateKey) })
}

export const SILENCE_DATED_AT_START = xxLifecycleWith((l) =>
  adding(REQUEST_GRANT)(
    dropping('granted_by_silence')(
      mapTransition('grant_by_silence', {
        to: { grant: 'land_board_granted' },
        operationOfLaw: { ...SILENCE, effectiveOn: 'clock_start' },
      })(l),
    ),
  ),
)

export const CLERK_TAKES_UP = xxLifecycleWith(mapTransition('take_up', { actors: ['clerk'] }), {
  lifecycleRoles: [{ key: 'clerk', label: 'Clerk' }],
})

export const DECIDE_AFTER_SILENCE_GUARD = {
  fact: 'event',
  event: 'xx.granted_by_silence',
  occurred: true,
} as const

export const DECIDE_AFTER_SILENCE = xxLifecycleWith(
  mapTransition('decide', { when: DECIDE_AFTER_SILENCE_GUARD }),
)
