import { evaluateCondition } from '@/features/lifecycle/facts/evaluate'
import { holdKindOf, pausedRuleKeys } from '@/features/lifecycle/holds/holdKindRules'
import type { ClockGroup, HoldKind, OnlyWhen, PackManifest } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { CONDITION_CONTEXT, conditionProbesAt } from './conditionCases'
import { manifestIssues, manifestWith, readLoaded } from './manifestSites'
import { attempt, type FieldProbe, probe } from './probe'

const KEY = 'xx.probe_hold'
const GROUPS: ClockGroup[] = [
  { key: 'xx.probe_group', label: 'Probe group', rules: ['xx.sr.decision'] },
  { key: 'xx.other_group', label: 'Other group', rules: ['xx.sr.court_window'] },
]

const HOLD: HoldKind = {
  key: KEY,
  label: 'Probe hold',
  pausesClocks: ['xx.sr.decision'],
  pausesClockGroups: ['xx.probe_group'],
  onPlace: [{ type: 'cancel_open_inspections', reason: 'permit_suspended' }],
  onRelease: [{ type: 'restore_review_period' }],
  releaseOn: { events: ['xx.review_opened'], clockElapses: ['xx.sr.decision'] },
}

function manifestOf(hold: HoldKind): PackManifest {
  return manifestWith({
    clockGroups: GROUPS,
    holdKinds: [...(XX_LIFECYCLE.manifest.holdKinds ?? []), hold],
  })
}

function holdProbe(
  mutate: (hold: HoldKind) => HoldKind,
  observe: (manifest: PackManifest, hold: HoldKind) => unknown,
): FieldProbe {
  return probe<HoldKind>({
    base: () => HOLD,
    mutate,
    observe: (hold) => observe(manifestOf(hold), hold),
  })
}

const paused = (manifest: PackManifest) =>
  readLoaded(manifest, (pack) => [...pausedRuleKeys(pack, holdKindOf(pack, KEY))].sort())

const found = (manifest: PackManifest) => readLoaded(manifest, (pack) => holdKindOf(pack, KEY))

const issues = (manifest: PackManifest) => manifestIssues(manifest)

function requiresObserved(condition: OnlyWhen): unknown {
  const manifest = manifestOf({ ...HOLD, requires: condition })
  const kind = manifest.holdKinds?.find((k) => k.key === KEY)
  return [
    manifestIssues(manifest),
    kind?.requires === undefined
      ? null
      : attempt(() => evaluateCondition(CONDITION_CONTEXT, kind.requires as OnlyWhen)),
  ]
}

export function holdKindProbes(): Record<string, FieldProbe> {
  return {
    'hold_kind.key': holdProbe((h) => ({ ...h, key: 'xx.renamed_hold' }), found),
    'hold_kind.pausesClocks': holdProbe(
      (h) => ({ ...h, pausesClocks: ['xx.sr.record_grant'] }),
      paused,
    ),
    'hold_kind.pausesClockGroups': holdProbe(
      (h) => ({ ...h, pausesClockGroups: ['xx.other_group'] }),
      paused,
    ),
    'hold_kind.onPlace.type': holdProbe(
      (h) => ({ ...h, onPlace: [{ type: 'place_hold', reason: 'permit_suspended' }] }),
      issues,
    ),
    'hold_kind.onRelease.type': holdProbe(
      (h) => ({ ...h, onRelease: [{ type: 'place_hold' }] }),
      issues,
    ),
    'hold_kind.releaseOn.events': holdProbe(
      (h) => ({ ...h, releaseOn: { ...h.releaseOn, events: ['xx.undeclared'] } }),
      issues,
    ),
    'hold_kind.releaseOn.clockElapses': holdProbe(
      (h) => ({ ...h, releaseOn: { ...h.releaseOn, clockElapses: ['xx.not_a_clock'] } }),
      issues,
    ),
    ...conditionProbesAt('hold_kind.requires', requiresObserved),
  }
}
