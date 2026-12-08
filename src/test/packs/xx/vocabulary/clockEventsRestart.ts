import type {
  ClockRule,
  Lifecycle,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_PACK } from '../index'
import { XX_PERMIT_LIFECYCLE } from '../permitLifecycle'
import { xxPackWith } from '../variants'

export const XX_ACTIVITY_KEY = 'xx.permit.activity'
export const XX_WORK_INSPECTED = 'xx.work_inspected'
export const XX_ACTIVE_PERMIT = 'xx.active_permit'
const XX_ACTIVE_PERMIT_LIFECYCLE = 'xx.active_permit_review'

const ACT_24 = { label: 'Vellmora Permit Act 24', url: 'https://laws.example/vellmora/24' }

const ACTIVITY: ClockRule = {
  kind: 'clock',
  key: XX_ACTIVITY_KEY,
  version: 1,
  label: 'Work must continue',
  citation: ACT_24,
  clockType: 'exercise_by',
  whose: 'applicant',
  startEvent: 'issued',
  length: { unit: 'months', value: 12 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The permit lapses after twelve months without work.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
  restartOn: [XX_WORK_INSPECTED],
}

const ACTIVE_PERMIT_LIFECYCLE: Lifecycle = {
  ...XX_PERMIT_LIFECYCLE,
  key: XX_ACTIVE_PERMIT_LIFECYCLE,
  transitions: [
    ...XX_PERMIT_LIFECYCLE.transitions,
    {
      key: 'record_work_inspected',
      label: 'Record an inspection of the work',
      from: 'issued',
      action: { type: 'staff_action' },
      actors: ['official'],
      emits: [XX_WORK_INSPECTED],
      citation: ACT_24,
    },
  ],
}

function activePermit(): ProceedingClassification {
  const base = XX_PACK.manifest.classifications.find((c) => c.key === 'xx.trade_permit')
  if (base === undefined) throw new TypeError('xx.trade_permit is missing')
  return {
    ...base,
    key: XX_ACTIVE_PERMIT,
    label: 'Permit with an activity clock',
    lifecycleKey: XX_ACTIVE_PERMIT_LIFECYCLE,
    mandatoryRuleKeys: [...base.mandatoryRuleKeys, XX_ACTIVITY_KEY],
  }
}

export const XX_ACTIVITY_RESTART: StatePack = xxPackWith({
  manifest: {
    rules: [...XX_PACK.manifest.rules, ACTIVITY],
    classifications: [...XX_PACK.manifest.classifications, activePermit()],
    lifecycles: [...(XX_PACK.manifest.lifecycles ?? []), ACTIVE_PERMIT_LIFECYCLE],
    events: [
      ...(XX_PACK.manifest.events ?? []),
      { key: XX_WORK_INSPECTED, label: 'Work inspected' },
    ],
  },
})
