import type { ClockRule } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'

export const KY_PRELIMINARY_PLAT_CLOCK = 'ky.plat.preliminary_decision'
export const KY_FINAL_PLAT_CLOCK = 'ky.plat.final_decision'

function platClock(key: string, label: string): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: { label: 'KRS 100.281(1)', url: krs(KY_STATUTE_IDS.krs100281) },
    clockType: 'action_due',
    whose: 'board',
    startEvent: 'application_received',
    length: { unit: 'days', value: 90 },
    direction: 'after',
    consequence: {
      kind: 'none_stated',
      text: 'KRS 100.281(1) requires every plat to be approved or disapproved within 90 days and states no consequence for a missed deadline. The plat shows as overdue.',
    },
    extension: { allowed: false, note: 'KRS 100.281(1) provides no extension.' },
    waivable: false,
    satisfiedBy: ['decided', 'issued'],
    overridePolicy: { policy: 'fixed' },
  }
}

export const KY_PLAT_RULES: ClockRule[] = [
  platClock(KY_PRELIMINARY_PLAT_CLOCK, 'Planning Commission decision on a preliminary plat'),
  platClock(KY_FINAL_PLAT_CLOCK, 'Planning Commission decision on a final plat'),
]
