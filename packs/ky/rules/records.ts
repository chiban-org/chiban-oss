import type { PackRule } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'

export const RECORDS_RULES: PackRule[] = [
  {
    kind: 'clock',
    key: 'ky.records.response',
    version: 1,
    label: 'Written decision on an open records request',
    citation: { label: 'KRS 61.880(1)', url: krs(KY_STATUTE_IDS.krs61880) },
    clockType: 'action_due',
    whose: 'official',
    startEvent: 'rtk_request_received',
    satisfiedBy: ['decided', 'rtk_time_statement'],
    length: { unit: 'business_days', value: 5 },
    direction: 'after',
    consequence: {
      kind: 'none_stated',
      text: 'KRS 61.880(1) requires a written decision within 5 days, excepting Saturdays, Sundays and legal holidays. The request shows as overdue.',
    },
    extension: { allowed: false, note: 'KRS 61.880(1) fixes the period for the written decision.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
  },
  {
    kind: 'clock',
    key: 'ky.records.delay',
    version: 1,
    label: 'Earliest date the town stated for making records available',
    citation: { label: 'KRS 61.872(5)', url: krs(KY_STATUTE_IDS.krs61872) },
    clockType: 'action_due',
    whose: 'official',
    startEvent: 'rtk_time_statement',
    satisfiedBy: ['decided'],
    length: { unit: 'stated_date' },
    direction: 'after',
    consequence: {
      kind: 'none_stated',
      text: 'The earliest date the town gave for records in active use, in storage or not otherwise available has passed.',
    },
    extension: {
      allowed: false,
      note: 'A delay beyond 5 days needs a detailed explanation of the cause and the place, time and earliest date (KRS 61.872(5)).',
    },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
  },
]
