import type {
  Lifecycle,
  LifecycleTransition,
  PackEvent,
  PackRule,
  StatePack,
} from '@/features/packs/schema'
import type { VestingKind } from '@/features/packs/schema/vesting'
import { XX_PERMIT_KEY } from './permitLifecycle'
import { xxPackWith } from './variants'
import { XX_VESTING_KEYS, XX_VESTING_PACK } from './vesting'

export const XX_ELECTION_KEYS = {
  amended: 'xx.application_amended',
  otherDays: 'xx.other_review_days',
} as const

export const XX_ELECTION_MOVES = {
  elect: 'elect',
  amend: 'amend_application',
} as const

const ANY_OPEN_STATE = ['submitted', 'under_review', 'decided', 'issued']

function electMove(recompute: boolean): LifecycleTransition {
  return {
    key: XX_ELECTION_MOVES.elect,
    label: 'Record the applicant election of rules',
    from: ANY_OPEN_STATE,
    action: {
      type: 'elect_version',
      settings: ['fee_schedule', 'clock_setting'],
      reopenedBy: [XX_ELECTION_KEYS.amended],
      ...(recompute ? { recompute: ['fee_schedule'] } : {}),
    },
    actors: ['applicant', 'official'],
  }
}

const AMEND: LifecycleTransition = {
  key: XX_ELECTION_MOVES.amend,
  label: 'Record an amendment to the application',
  from: ANY_OPEN_STATE,
  action: { type: 'staff_action' },
  actors: ['official'],
  emits: [XX_ELECTION_KEYS.amended],
}

const EVENTS: PackEvent[] = [{ key: XX_ELECTION_KEYS.amended, label: 'Application amended' }]

const base = XX_VESTING_PACK.manifest

function choiceKinds(optIn: boolean): VestingKind[] {
  return (base.vestingKinds ?? []).map((k) =>
    k.key === XX_VESTING_KEYS.series && optIn
      ? { ...k, optInLater: ['fee_schedule', 'clock_setting'] }
      : k,
  )
}

function permitWith(recompute: boolean): Lifecycle[] {
  return (base.lifecycles ?? []).map((l) =>
    l.key === XX_PERMIT_KEY
      ? { ...l, transitions: [...l.transitions, electMove(recompute), AMEND] }
      : l,
  )
}

const OTHER_DAYS: PackRule = {
  kind: 'town_setting',
  key: XX_ELECTION_KEYS.otherDays,
  version: 1,
  label: 'Days to review a permit of another type',
  citation: { label: 'Vellmora Permit Act 45', url: 'https://laws.example/vellmora/permit-act' },
  unit: 'days',
  overridePolicy: { policy: 'delegated_choice', range: { min: 5, max: 90 }, default: 30 },
}

const RULES = [...base.rules, OTHER_DAYS]

function electionPack(recompute: boolean, optIn = true): StatePack {
  return xxPackWith({
    manifest: {
      rules: RULES,
      lifecycles: permitWith(recompute),
      events: [...(base.events ?? []), ...EVENTS],
      linkKinds: base.linkKinds,
      vestingKinds: choiceKinds(optIn),
    },
    pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
  })
}

export const XX_ELECTION_PACK: StatePack = electionPack(false)
export const XX_ELECTION_RECOMPUTE_PACK: StatePack = electionPack(true)
export const XX_ELECTION_NO_OPT_IN_PACK: StatePack = electionPack(false, false)

const LOWER_OF_FEES: VestingKind['modes'] = { fee_schedule: { mode: 'lower_of' } }

export const XX_ELECTION_LOWER_PACK: StatePack = xxPackWith({
  manifest: {
    ...XX_ELECTION_PACK.manifest,
    vestingKinds: (XX_ELECTION_PACK.manifest.vestingKinds ?? []).map((k) =>
      k.key === XX_VESTING_KEYS.series ? { ...k, modes: LOWER_OF_FEES } : k,
    ),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
