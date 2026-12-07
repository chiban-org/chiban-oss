import type {
  ClockRule,
  Lifecycle,
  LifecycleTransition,
  PackEvent,
  StatePack,
} from '@/features/packs/schema'
import type { VestingKind } from '@/features/packs/schema/vesting'
import { XX_PERMIT_KEY } from './permitLifecycle'
import { xxPackWith } from './variants'
import { XX_LAPSE_RULE, XX_VESTING_KEYS, XX_VESTING_PACK } from './vesting'

export const XX_ELECTION_KEYS = {
  amended: 'xx.application_amended',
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

export const XX_AMENDED_REVIEW_RULE: ClockRule = {
  ...XX_LAPSE_RULE,
  key: 'xx.amended.review',
  label: 'Review an amended application',
  clockType: 'action_due',
  whose: 'official',
  startEvent: XX_ELECTION_KEYS.amended,
  onlyWhen: undefined,
  length: { unit: 'days', value: 30 },
}

const RULES = [...base.rules, XX_AMENDED_REVIEW_RULE]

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
