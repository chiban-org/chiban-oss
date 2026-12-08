import type { HoldKind, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '../lifecycle'
import { XX_SR_DECISION_KEY } from '../lifecycleRules'
import { xxLifecycleWith } from '../lifecycleVariants'

export const XX_RELEASE_DEFICIENCY = 'xx.deficiency'
export const XX_RELEASE_SURVEY_WAIT = 'xx.survey_wait'
export const XX_RELEASE_ADDED_DAYS = 10
export const XX_RELEASE_REASON =
  'Vellmora Permit Act 25 adds ten days once the deficiency is cured.'

const RELEASE_CITATION = {
  label: 'Vellmora Permit Act 25',
  url: 'https://laws.example/vellmora/25',
}

function holdMove(
  key: string,
  label: string,
  holdKind: string,
  place: boolean,
): LifecycleTransition {
  return {
    key,
    label,
    from: 'before_land_board',
    action: { type: 'staff_action' },
    actors: ['official'],
    effects: [{ type: place ? 'place_hold' : 'release_hold', holdKind, target: 'self' }],
  }
}

const HOLD_MOVES: LifecycleTransition[] = [
  holdMove('send_deficiency', 'Send a deficiency notice', XX_RELEASE_DEFICIENCY, true),
  holdMove('cure_deficiency', 'Record the cure', XX_RELEASE_DEFICIENCY, false),
  holdMove('start_survey_wait', 'Wait for the survey', XX_RELEASE_SURVEY_WAIT, true),
  holdMove('end_survey_wait', 'Receive the survey', XX_RELEASE_SURVEY_WAIT, false),
]

function releaseKinds(ifOpen: boolean): HoldKind[] {
  return [
    {
      key: XX_RELEASE_DEFICIENCY,
      label: 'Deficiency notice',
      pausesClocks: [XX_SR_DECISION_KEY],
      citation: RELEASE_CITATION,
      onRelease: [
        {
          type: 'adjust_clock',
          clock: XX_SR_DECISION_KEY,
          kind: 'tolling',
          days: XX_RELEASE_ADDED_DAYS,
          reason: XX_RELEASE_REASON,
          ...(ifOpen ? { ifOpen: true as const } : {}),
        },
      ],
    },
    {
      key: XX_RELEASE_SURVEY_WAIT,
      label: 'Survey wait',
      pausesClocks: [XX_SR_DECISION_KEY],
    },
  ]
}

function releaseVariant(ifOpen: boolean): StatePack {
  return xxLifecycleWith(
    (lifecycle) => ({ ...lifecycle, transitions: [...lifecycle.transitions, ...HOLD_MOVES] }),
    { holdKinds: [...(XX_LIFECYCLE.manifest.holdKinds ?? []), ...releaseKinds(ifOpen)] },
  )
}

export const XX_RELEASE_LENGTH: StatePack = releaseVariant(true)
export const XX_RELEASE_LENGTH_WITHOUT_IF_OPEN: StatePack = releaseVariant(false)
