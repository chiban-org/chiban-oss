import { AppError, ErrorIds } from '@/constants/errorIds'
import type {
  ClockRule,
  Lifecycle,
  LifecycleTransition,
  PackManifest,
} from '@/features/packs/schema'
import type { OperationOfLawSpec } from '@/features/packs/schema/lifecycle'
import { XX_LIFECYCLE, XX_REVIEW_PROCESS } from './lifecycle'
import { XX_SR_DECISION_KEY, XX_SR_RECORD_GRANT_KEY } from './lifecycleRules'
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

const RECEIVED_LONG_AGO = {
  fact: 'eventDate',
  event: 'received',
  onOrBefore: { daysBeforeTransition: 20 },
} as const

function withClockRule(key: string, patch: Partial<ClockRule>): Partial<PackManifest> {
  return {
    rules: XX_LIFECYCLE.manifest.rules.map((r) =>
      r.key === key && r.kind === 'clock' ? { ...r, ...patch } : r,
    ),
  }
}

export const DECISION_ONLY_FOR_OLD_FILINGS = xxLifecycleWith(
  (l) => l,
  withClockRule(XX_SR_DECISION_KEY, { onlyWhen: RECEIVED_LONG_AGO }),
)

export const LONGER_FOLLOW_UP_FOR_OLD_FILINGS = xxLifecycleWith(
  (l) => l,
  withClockRule(XX_SR_RECORD_GRANT_KEY, {
    length: { unit: 'days', cases: [{ when: RECEIVED_LONG_AGO, value: 120 }], otherwise: 90 },
  }),
)

function decisionRule(): ClockRule {
  const rule = XX_LIFECYCLE.manifest.rules.find((r) => r.key === XX_SR_DECISION_KEY)
  if (rule?.kind !== 'clock') throw new AppError(ErrorIds.DB_INVARIANT, 'xx has no decision clock')
  return rule
}

export const DECISION_V2_BY_SWITCH = xxLifecycleWith((l) => l, {
  rules: [
    ...XX_LIFECYCLE.manifest.rules,
    {
      ...decisionRule(),
      version: 2,
      length: {
        unit: 'days',
        cases: [{ when: { fact: 'switch', key: 'xx.silence_grants', is: true }, value: 45 }],
        otherwise: 30,
      },
    },
  ],
})

export const SILENCE_WHILE_RUNNING = xxLifecycleWith(
  mapTransition('grant_by_silence', {
    when: { fact: 'clock', clock: XX_SR_DECISION_KEY, status: 'running' },
  }),
)

export const SILENCE_AFTER_ISSUE = xxLifecycleWith(
  mapTransition('grant_by_silence', { when: { fact: 'event', event: 'issued', occurred: true } }),
)

export const DECISION_AS_FILING_WINDOW = xxLifecycleWith(
  (l) => l,
  withClockRule(XX_SR_DECISION_KEY, { clockType: 'filing_window' }),
)
