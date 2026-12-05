import { AppError, ErrorIds } from '@/constants/errorIds'
import { lifecycleForClassification } from '@/features/lifecycle/pinnedLifecycle'
import { satisfiedOn } from '@/features/lifecycle/runner/satisfiers'
import type { ClockRule, ProceedingClassification } from '@/features/packs/schema'
import { XX_LIFECYCLE, XX_SITE_REVIEW } from '@/test/packs/xx/lifecycle'
import { XX_SR_RULES } from '@/test/packs/xx/lifecycleRules'
import { PROBE_CONTEXT } from './factProbes'
import { type FieldProbe, probe } from './probe'

function decisionClock(): ClockRule {
  const rule = XX_SR_RULES[0]
  if (rule === undefined)
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'xx has no site review clocks')
  return rule
}

function satisfierProbe(base: ClockRule['satisfiedBy'], changed: ClockRule['satisfiedBy']) {
  return probe<ClockRule>({
    base: () => ({ ...decisionClock(), satisfiedBy: base }),
    mutate: (r) => ({ ...r, satisfiedBy: changed }),
    observe: (r) => satisfiedOn(r.satisfiedBy, PROBE_CONTEXT.events, 0),
  })
}

export function lifecycleProbes(): Record<string, FieldProbe> {
  return {
    'clock.satisfiedBy': satisfierProbe(['decided'], ['issued']),
    'clock.satisfiedBy.allOf': satisfierProbe(
      { allOf: ['decided', 'xx.review_opened'] },
      { allOf: ['decided', 'issued'] },
    ),
    'classification.lifecycleKey': probe<ProceedingClassification>({
      base: () => XX_SITE_REVIEW,
      mutate: ({ lifecycleKey: _removed, ...rest }) => rest,
      observe: (c) =>
        lifecycleForClassification(
          { classifications: [c], lifecycles: XX_LIFECYCLE.manifest.lifecycles },
          c.key,
        )?.key,
    }),
  }
}
