import type { PackManifest, VestingKind } from '@/features/packs/schema'
import { type VestingRecordRow, vestingKindOf, vests } from '@/features/vesting/active'
import { modeOf } from '@/features/vesting/modes'
import { XX_VESTING_KEYS, XX_VESTING_KINDS, XX_VESTING_PACK } from '@/test/packs/xx/vesting'
import { manifestIssues, manifestWith, readLoaded } from './manifestSites'
import { type FieldProbe, probe } from './probe'

type Observe = (manifest: PackManifest) => unknown

const KEY = 'xx.probe_vesting'
const K = XX_VESTING_KEYS

const KIND: VestingKind = {
  key: KEY,
  label: 'Probe vesting',
  citation: { label: 'Vellmora Permit Act 45', url: 'https://laws.example/vellmora/permit-act' },
  fixedBy: [{ event: 'received', on: 'case' }],
  endedBy: [K.dormant],
  term: { unit: 'months', value: 12 },
  settings: ['fee_schedule', 'clock_setting'],
  modes: { fee_schedule: { mode: 'window', length: { unit: 'days', value: 30 } } },
  optInLater: ['inspection_checklist'],
  passesBy: K.seriesOf,
}

const manifestOf = (kind: VestingKind): PackManifest =>
  manifestWith({ vestingKinds: [...XX_VESTING_KINDS, kind] }, XX_VESTING_PACK.manifest)

function vestingProbe(
  mutate: (kind: VestingKind) => VestingKind,
  observe: Observe,
  base: VestingKind = KIND,
): FieldProbe {
  return probe<VestingKind>({
    base: () => base,
    mutate,
    observe: (kind) => observe(manifestOf(kind)),
  })
}

const RECORD = { vestingKind: KEY } as VestingRecordRow

const found: Observe = (manifest) => readLoaded(manifest, () => vestingKindOf(KEY) !== null)
const vestsFees: Observe = (manifest) => readLoaded(manifest, () => vests(RECORD, 'fee_schedule'))
const feeMode: Observe = (manifest) =>
  readLoaded(manifest, () => modeOf(vestingKindOf(KEY), 'fee_schedule'))

export function vestingKindProbes(): Record<string, FieldProbe> {
  return {
    'vesting_kind.key': vestingProbe((k) => ({ ...k, key: 'xx.renamed_vesting' }), found),
    'vesting_kind.settings': vestingProbe(
      (k) => ({ ...k, settings: ['clock_setting'] }),
      vestsFees,
    ),
    'vesting_kind.modes': vestingProbe(
      (k) => ({ ...k, modes: { fee_schedule: { mode: 'as_of' } } }),
      feeMode,
    ),
    'vesting_kind.fixedBy.event': vestingProbe(
      (k) => ({ ...k, fixedBy: [{ event: 'xx.undeclared', on: 'case' }] }),
      manifestIssues,
    ),
    'vesting_kind.endedBy': vestingProbe(
      (k) => ({ ...k, endedBy: ['xx.undeclared'] }),
      manifestIssues,
    ),
    'vesting_kind.passesBy': vestingProbe((k) => ({ ...k, passesBy: 'xx.nope' }), manifestIssues),
    'vesting_kind.runsWithLand': vestingProbe(
      (k) => ({ ...k, runsWithLand: true }),
      manifestIssues,
      { ...KIND, passesBy: undefined },
    ),
    'vesting_kind.optInLater': vestingProbe(
      (k) => ({ ...k, optInLater: ['local_options'] }),
      manifestIssues,
    ),
  }
}
