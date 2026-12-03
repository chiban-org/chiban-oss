import {
  applicableResubmissionBar,
  barWindowStart,
  resubmissionWarningText,
} from '@/features/mapAmendments/resubmissionWarning'
import { loadPack } from '@/features/packs/loadPack'
import { withPackForTest } from '@/features/packs/registry'
import type { LocalOptionValues, ProceedingClassification } from '@/features/packs/schema'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_CLASSIFICATION_KEY } from '@/test/packs/xx/mapAmendmentRules'
import type { CivilDate } from '@/types/civilDate'
import { classificationOf, type FieldProbe, probe } from './probe'

type Bar = NonNullable<ProceedingClassification['resubmissionBar']>

const SNAPSHOTS: LocalOptionValues[] = [
  { map_amendment_resubmission_bar: true, map_amendment_regime: 'krs_100_211' },
  { map_amendment_resubmission_bar: false, map_amendment_regime: 'krs_100_211' },
  { map_amendment_resubmission_bar: false, map_amendment_regime: 'krs_100_2111' },
  { map_amendment_post_request_deadline: true, map_amendment_regime: 'krs_100_211' },
]
const DENIAL = { number: 'MA-2026-0003', decidedOn: '2026-06-01' as CivilDate }
const RECEIVED = '2027-01-11' as CivilDate

function observeBar(c: ProceedingClassification): unknown {
  return SNAPSHOTS.map((options) => {
    const bar = applicableResubmissionBar(c, options, loadPack().localOptions)
    return bar === null
      ? null
      : {
          windowStart: barWindowStart(bar, RECEIVED),
          text: resubmissionWarningText(bar, c, DENIAL),
          citation: bar.citation,
        }
  })
}

function barProbe(mutate: (bar: Bar) => Bar): FieldProbe {
  const inner = probe<ProceedingClassification>({
    base: () => classificationOf(XX_MA_CLASSIFICATION_KEY),
    mutate: (c) =>
      c.resubmissionBar === undefined ? c : { ...c, resubmissionBar: mutate(c.resubmissionBar) },
    observe: observeBar,
  })
  return { run: () => withPackForTest(XX_MAP_AMENDMENT, () => inner.run()) }
}

export function resubmissionProbes(): Record<string, FieldProbe> {
  return {
    'classification.resubmissionBar.appliesWhen.option': barProbe((bar) => ({
      ...bar,
      appliesWhen: { option: 'map_amendment_post_request_deadline', is: true },
    })),
    'classification.resubmissionBar.appliesWhen.is': barProbe((bar) => ({
      ...bar,
      appliesWhen: { option: 'map_amendment_resubmission_bar', is: false },
    })),
    'classification.resubmissionBar.appliesWhen.in': barProbe((bar) => ({
      ...bar,
      appliesWhen: { option: 'map_amendment_regime', in: ['krs_100_2111'] },
    })),
    'classification.resubmissionBar.months': barProbe((bar) => ({ ...bar, months: 6 })),
    'classification.resubmissionBar.citation.label': barProbe((bar) => ({
      ...bar,
      citation: { ...bar.citation, label: 'Vellmora Code 10' },
    })),
    'classification.resubmissionBar.citation.url': barProbe((bar) => ({
      ...bar,
      citation: { ...bar.citation, url: 'https://laws.example/vellmora/other' },
    })),
  }
}
