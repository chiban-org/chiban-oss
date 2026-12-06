import { AppError, ErrorIds } from '@/constants/errorIds'
import { townValueFromBody } from '@/features/clocks/scopedKeys'
import { anchoredStartDate, clockLetterLine } from '@/features/lifecycle/clockAnchor'
import { lifecycleForClassification } from '@/features/lifecycle/pinnedLifecycle'
import { satisfiedOn } from '@/features/lifecycle/runner/satisfiers'
import { localOptionEditorModel } from '@/features/localOptions/editorModel'
import {
  type ClockRule,
  ClockRuleSchema,
  type ProceedingClassification,
  type TownFact,
} from '@/features/packs/schema'
import { lifecycleChoiceIssues } from '@/features/packs/schema/lifecycleChoiceIssues'
import { XX_LIFECYCLE, XX_SITE_REVIEW } from '@/test/packs/xx/lifecycle'
import {
  XX_PROCEDURE_FACT_KEY,
  xxChoiceClassification,
  xxChoiceManifest,
} from '@/test/packs/xx/lifecycleChoice'
import { XX_SR_RULES } from '@/test/packs/xx/lifecycleRules'
import type { CivilDate } from '@/types/civilDate'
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

function choiceClassificationProbe(
  mutate: (
    by: NonNullable<ProceedingClassification['lifecycleBy']>,
  ) => ProceedingClassification['lifecycleBy'],
) {
  return probe<ProceedingClassification>({
    base: () => xxChoiceClassification({}),
    mutate: (c) => ({
      ...c,
      lifecycleBy: c.lifecycleBy === undefined ? undefined : mutate(c.lifecycleBy),
    }),
    observe: (c) => lifecycleChoiceIssues({ ...xxChoiceManifest(), classifications: [c] }),
  })
}

function procedureFact(): TownFact {
  const found = xxChoiceManifest().localOptions.townFacts.find(
    (f) => f.key === XX_PROCEDURE_FACT_KEY,
  )
  if (found === undefined)
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'xx has no procedure town fact')
  return found
}

function choicesProbe(
  change: (choices: NonNullable<TownFact['choices']>) => NonNullable<TownFact['choices']>,
) {
  const withFact = (fact: TownFact) => {
    const manifest = xxChoiceManifest()
    return {
      ...manifest,
      localOptions: {
        ...manifest.localOptions,
        townFacts: manifest.localOptions.townFacts.map((f) => (f.key === fact.key ? fact : f)),
      },
    }
  }
  return probe<TownFact>({
    base: procedureFact,
    mutate: (fact) => ({ ...fact, choices: change(fact.choices ?? []) }),
    observe: (fact) => ({
      issues: lifecycleChoiceIssues(withFact(fact)),
      model: localOptionEditorModel(withFact(fact).localOptions),
    }),
  })
}

function letterProbe(which: 'open' | 'lapsed') {
  return probe<ClockRule>({
    base: () => ({ ...decisionClock(), letterText: { [which]: 'Due {due}.' } }),
    mutate: (r) => ({ ...r, letterText: { [which]: 'Due on {due}.' } }),
    observe: (r) => clockLetterLine(r, which, '2027-03-16'),
  })
}

export function lifecycleProbes(): Record<string, FieldProbe> {
  return {
    'clock.satisfiedBy': satisfierProbe(['decided'], ['issued']),
    'clock.satisfiedBy.allOf': satisfierProbe(
      { allOf: ['decided', 'xx.review_opened'] },
      { allOf: ['decided', 'issued'] },
    ),
    'clock.anchorEvent': probe<ClockRule>({
      base: () => ({ ...decisionClock(), anchorEvent: 'xx.review_opened' }),
      mutate: (r) => ({ ...r, anchorEvent: 'decided' }),
      observe: (r) => anchoredStartDate(r, PROBE_CONTEXT.events, '2027-01-01' as CivilDate),
    }),
    'clock.letterText.open': letterProbe('open'),
    'clock.letterText.lapsed': letterProbe('lapsed'),
    'clock.length.scope': probe<ClockRule>({
      base: () => ({ ...decisionClock(), length: { unit: 'days', fromSetting: 'xx.sr.days' } }),
      mutate: (r) => ({
        ...r,
        length: { unit: 'days', fromSetting: 'xx.sr.days', scope: 'application_type' },
      }),
      observe: (r) => {
        const length = ClockRuleSchema.parse(r).length
        return townValueFromBody(
          { ruleKey: 'xx.sr.days', value: 30, byApplicationType: { XT: 45 } },
          'fromSetting' in length ? length.scope : undefined,
          'XT',
        )
      },
    }),
    'classification.lifecycleBy.townFact': choiceClassificationProbe((by) => ({
      ...by,
      townFact: 'xx.households',
    })),
    'classification.lifecycleBy.lifecycles': choiceClassificationProbe((by) => ({
      ...by,
      lifecycles: { county: by.default },
    })),
    'classification.lifecycleBy.default': choiceClassificationProbe((by) => ({
      ...by,
      default: 'xx.nowhere',
    })),
    'town_fact.choices.key': choicesProbe((choices) =>
      choices.map((c) => (c.key === 'city' ? { ...c, key: 'town' } : c)),
    ),
    'town_fact.choices.label': choicesProbe((choices) =>
      choices.map((c) => ({ ...c, label: `${c.label} rules` })),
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
