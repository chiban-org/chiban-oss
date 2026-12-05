import { AppError, ErrorIds } from '@/constants/errorIds'
import type { LifecycleTransition } from '@/features/packs/schema'
import type { OperationOfLawSpec } from '@/features/packs/schema/lifecycle'
import { XX_LIFECYCLE, XX_REVIEW_PROCESS } from './lifecycle'
import { XX_SR_DECISION_KEY, XX_SR_RECORD_GRANT_KEY } from './lifecycleRules'
import {
  mapTransition,
  REQUEST_GRANT,
  withSwitchDefault,
  xxLifecycleWith,
} from './lifecycleVariants'

const NOTE_COURT_ORDER: LifecycleTransition = {
  key: 'note_court_order',
  label: 'Note a court order',
  from: 'before_land_board',
  action: { type: 'court_ruling', outcomes: ['remanded'] },
  actors: ['court'],
}

export const WHEN_EVENT_MISSING = xxLifecycleWith(
  mapTransition('take_up', {
    when: { fact: 'event', event: 'xx.granted_by_silence', occurred: true },
  }),
)

export const EXTENSIONS_ON = xxLifecycleWith(
  (l) => l,
  withSwitchDefault('xx.extensions_allowed', true),
)

export const REQUEST_ON_TAKE_UP = xxLifecycleWith((l) => ({
  ...l,
  transitions: [...l.transitions, REQUEST_GRANT],
}))

export const OUTCOME_EVENTS = xxLifecycleWith(
  (l) => ({
    ...l,
    transitions: l.transitions.map((t) =>
      t.key === 'decide' ? { ...t, outcomeEmits: { deny: ['xx.refused'] } } : t,
    ),
  }),
  {
    rules: XX_LIFECYCLE.manifest.rules.map((r) =>
      r.key === XX_SR_RECORD_GRANT_KEY && r.kind === 'clock'
        ? { ...r, cancelledBy: 'xx.refused' }
        : r,
    ),
    events: [...(XX_LIFECYCLE.manifest.events ?? []), { key: 'xx.refused', label: 'Refused' }],
  },
)

export const COURT_ORDER = xxLifecycleWith((l) => ({
  ...l,
  transitions: [...l.transitions, NOTE_COURT_ORDER],
}))

export const EMIT_ON_PARENT_ON_TAKE_UP = xxLifecycleWith(
  mapTransition('take_up', { effects: [{ type: 'emit_on_parent', event: 'xx.review_opened' }] }),
)

export const DECIDE_ONLY_WHILE_RUNNING = xxLifecycleWith(
  mapTransition('decide', {
    when: { fact: 'clock', clock: XX_SR_DECISION_KEY, status: 'running' },
  }),
)

function silenceSpec(): OperationOfLawSpec {
  const spec = XX_REVIEW_PROCESS.transitions.find(
    (t) => t.key === 'grant_by_silence',
  )?.operationOfLaw
  if (spec === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'xx has no grant by silence')
  return spec
}

const SILENCE = silenceSpec()

export const SILENCE_OFF = xxLifecycleWith((l) => l, withSwitchDefault('xx.silence_grants', false))

export const PRECONDITION_UNMET = xxLifecycleWith(
  mapTransition('grant_by_silence', {
    operationOfLaw: {
      ...SILENCE,
      precondition: { fact: 'event', event: 'issued', occurred: true },
    },
  }),
)

export const ON_REQUEST = xxLifecycleWith((l) => ({
  ...l,
  transitions: [
    ...l.transitions.map((t) =>
      t.key === 'grant_by_silence'
        ? {
            ...t,
            operationOfLaw: {
              ...SILENCE,
              trigger: 'on_request_after_elapse' as const,
              effectiveOn: 'request_on' as const,
            },
          }
        : t,
    ),
    REQUEST_GRANT,
  ],
}))

export const ON_FINALITY = xxLifecycleWith(
  mapTransition('grant_by_silence', {
    operationOfLaw: { ...SILENCE, trigger: 'on_finality' },
  }),
)
