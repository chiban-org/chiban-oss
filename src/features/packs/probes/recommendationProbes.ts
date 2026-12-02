import { checkAdjustment } from '@/features/clocks/adjustClock'
import { keysSatisfiedByRecommendation } from '@/features/clocks/ruleEngine'
import { clockRule, type FieldProbe, probe } from '@/features/packs/probes/probe'
import type { ClockRule } from '@/features/packs/schema'

export function recommendationProbes(): Record<string, FieldProbe> {
  return {
    'clock.satisfiedByRecommendation': probe<ClockRule>({
      base: () => clockRule('nh.pb.decision'),
      mutate: (r) => ({ ...r, satisfiedByRecommendation: true }),
      observe: (r) => keysSatisfiedByRecommendation([r]),
    }),
    'clock.waiverConsent': probe<ClockRule>({
      base: () => ({ ...clockRule('nh.pb.decision'), waivable: true }),
      mutate: (r) => ({ ...r, waiverConsent: 'applicant_written' }),
      observe: (r) => checkAdjustment(r, { kind: 'waiver', applicantConsent: true }),
    }),
  }
}
