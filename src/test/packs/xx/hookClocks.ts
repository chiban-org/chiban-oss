import type { ClockRule } from '@/features/packs/schema'
import {
  XX_HOOK_ANSWER_KEY,
  XX_HOOK_CERTIFICATE_KEY,
  XX_HOOK_OPENED,
  XX_HOOK_WINDOW_KEY,
} from './hookKeys'
import { XX_SR_CITATION } from './lifecycleRules'

const SHARED = {
  kind: 'clock',
  version: 1,
  citation: XX_SR_CITATION,
  direction: 'after',
  overridePolicy: { policy: 'fixed' },
} as const

export const XX_HOOK_ANSWER: ClockRule = {
  ...SHARED,
  key: XX_HOOK_ANSWER_KEY,
  label: 'Answer deadline',
  clockType: 'action_due',
  whose: 'official',
  startEvent: XX_HOOK_OPENED,
  length: { unit: 'days', value: 30 },
  consequence: { kind: 'lifecycle_outcome', text: 'The application is granted if nobody answers.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: true,
  allowedAdjustments: ['waiver', 'tolling'],
  satisfiedBy: ['final_action_taken'],
}

export const XX_HOOK_WINDOW: ClockRule = {
  ...SHARED,
  key: XX_HOOK_WINDOW_KEY,
  label: 'Challenge window',
  clockType: 'filing_window',
  whose: 'third_party',
  startEvent: 'final_action_taken',
  length: { unit: 'days', value: 30 },
  consequence: { kind: 'none_stated', text: 'A challenge filed after this date is late.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
}

export const XX_HOOK_CERTIFICATE: ClockRule = {
  ...SHARED,
  key: XX_HOOK_CERTIFICATE_KEY,
  label: 'Restriction certificate',
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'final_action_taken',
  length: { unit: 'days', value: 30 },
  consequence: { kind: 'none_stated', text: 'The certificate is overdue.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  onlyWhen: { fact: 'restrictionImposed', is: true },
}
