import type { RuleTransition } from '@/features/packs/ruleTransitions'
import type { ClockRule, HoldKind, LifecycleTransition, StatePack } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { XX_LIFECYCLE } from '../lifecycle'
import { XX_SR_DECISION_KEY, XX_SR_RECORD_GRANT_KEY } from '../lifecycleRules'
import { xxLifecycleWith } from '../lifecycleVariants'

export const XX_RECORDING_WINDOW_CITATION = {
  label: 'Vellmora Permit Act 46',
  url: 'https://laws.example/vellmora/46',
}

function recordGrantV1(): ClockRule {
  const rule = XX_LIFECYCLE.manifest.rules.find((r) => r.key === XX_SR_RECORD_GRANT_KEY)
  if (rule?.kind !== 'clock') throw new TypeError('xx has no record grant clock')
  return rule
}

export const XX_RECORD_GRANT_LONGER: ClockRule = {
  ...recordGrantV1(),
  version: 2,
  citation: XX_RECORDING_WINDOW_CITATION,
  length: { unit: 'days', value: 120 },
}

export const XX_RECORDING_EXTENDED: StatePack = xxLifecycleWith((lifecycle) => lifecycle, {
  rules: [...XX_LIFECYCLE.manifest.rules, XX_RECORD_GRANT_LONGER],
})

export const XX_RECORDING_EXTENSION: RuleTransition = {
  id: 'xx.recording_extension_2026',
  ruleKey: XX_SR_RECORD_GRANT_KEY,
  fromVersion: 1,
  toVersion: 2,
  policy: 'switch',
  reason: 'Vellmora Permit Act 46 gives decisions granted in 2026 longer to record.',
  onlyClocks: { startedOnOrBefore: '2026-12-31' as CivilDate, statuses: ['running'] },
}

export const XX_PETITION_CITATION = {
  label: 'Vellmora Permit Act 48',
  url: 'https://laws.example/vellmora/48',
}

export const XX_PETITION_HOLD = 'xx.petition_hold'

const PETITION_HOLD: HoldKind = {
  key: XX_PETITION_HOLD,
  label: 'Environmental petition',
  pausesClocks: [XX_SR_DECISION_KEY],
  blocksMoves: ['take_up'],
  requires: { fact: 'event', event: 'xx.review_opened', occurred: false },
  reachesLaterCasesAtParcel: { kinds: ['application'] },
  citation: XX_PETITION_CITATION,
}

function staffMove(
  key: string,
  label: string,
  effects: LifecycleTransition['effects'],
): LifecycleTransition {
  return {
    key,
    label,
    from: 'lodged',
    action: { type: 'staff_action' },
    actors: ['official'],
    citation: XX_PETITION_CITATION,
    ...(effects === undefined ? {} : { effects }),
  }
}

const PETITION_MOVES: LifecycleTransition[] = [
  staffMove('file_petition', 'Record the environmental petition', [
    { type: 'place_hold', holdKind: XX_PETITION_HOLD, target: 'self' },
  ]),
  staffMove('resolve_petition', 'Record the petition decided', [
    { type: 'release_hold', holdKind: XX_PETITION_HOLD, target: 'self' },
    { type: 'release_reached_holds', holdKind: XX_PETITION_HOLD },
  ]),
  staffMove('note_survey', 'Note the survey received', undefined),
]

const decisionFromFiling = XX_LIFECYCLE.manifest.rules.map((r) =>
  r.key === XX_SR_DECISION_KEY ? { ...r, startEvent: 'received' } : r,
)

export const XX_PETITION_REACH: StatePack = xxLifecycleWith(
  (lifecycle) => ({ ...lifecycle, transitions: [...lifecycle.transitions, ...PETITION_MOVES] }),
  {
    rules: decisionFromFiling,
    holdKinds: [...(XX_LIFECYCLE.manifest.holdKinds ?? []), PETITION_HOLD],
    disclosure: [
      ...(XX_LIFECYCLE.manifest.disclosure ?? []),
      {
        caseKind: 'application',
        disclosable: { fact: 'hold', kind: XX_PETITION_HOLD, active: false },
        citation: XX_PETITION_CITATION,
      },
    ],
  },
)
