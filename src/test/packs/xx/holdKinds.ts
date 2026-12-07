import type { ClockGroup, HoldKind } from '@/features/packs/schema'
import { XX_HOOK_ANSWER_KEY } from './hookKeys'
import { XX_SR_CITATION } from './lifecycleRules'

export const XX_STAY_KIND = 'xx.stay'

export const XX_HOLD_KINDS: HoldKind[] = [
  {
    key: XX_STAY_KIND,
    label: 'Stay',
    pausesClocks: [XX_HOOK_ANSWER_KEY],
    blocksMoves: ['grant'],
  },
]

export const XX_HM = {
  overall: 'xx.am.overall',
  completeness: 'xx.am.completeness',
  meeting: 'xx.am.meeting',
  incompleteLimit: 'xx.or.incomplete_limit',
  frames: 'xx.frames',
  opened: 'xx.hm.opened',
  perilCertified: 'xx.peril_certified',
  markedIncomplete: 'xx.marked_incomplete',
  responseReceived: 'xx.response_received',
  deficiency: 'xx.deficiency',
  perilStay: 'xx.peril_stay',
  incomplete: 'xx.incomplete',
  reviewPause: 'xx.review_pause',
  firstWait: 'xx.first_wait',
  secondWait: 'xx.second_wait',
  firstWaitLimit: 'xx.hm.first_wait_limit',
  secondWaitLimit: 'xx.hm.second_wait_limit',
  waitsStarted: 'xx.hm.waits_started',
  answer: 'xx.hm.answer',
  answerStarted: 'xx.hm.answer_started',
} as const

export const XX_FRAMES_GROUP: ClockGroup = {
  key: XX_HM.frames,
  label: 'Review time frames',
  rules: [XX_HM.overall, XX_HM.completeness],
}

export const XX_HOLD_MODEL_KINDS: HoldKind[] = [
  {
    key: XX_HM.deficiency,
    label: 'Deficiency notice',
    pausesClockGroups: [XX_HM.frames],
    citation: XX_SR_CITATION,
  },
  {
    key: XX_HM.perilStay,
    label: 'Stay pending appeal',
    requires: { fact: 'event', event: XX_HM.perilCertified, occurred: false },
    citation: XX_SR_CITATION,
  },
  {
    key: XX_HM.incomplete,
    label: 'Incomplete application',
    pausesClocks: [XX_HM.overall, XX_HM.completeness],
    releaseOn: { events: [XX_HM.responseReceived], clockElapses: [XX_HM.incompleteLimit] },
    citation: XX_SR_CITATION,
  },
  {
    key: XX_HM.reviewPause,
    label: 'Review pause',
    pausesClocks: [XX_HM.overall],
    statusLabel: 'Paused for review',
    onPlace: [{ type: 'cancel_open_inspections', reason: 'permit_suspended' }],
    onRelease: [{ type: 'restore_review_period' }],
  },
]

export const XX_WAIT_KINDS: HoldKind[] = [
  {
    key: XX_HM.firstWait,
    label: 'First wait',
    releaseOn: { clockElapses: [XX_HM.firstWaitLimit] },
    onRelease: [
      {
        type: 'adjust_clock',
        clock: XX_HM.secondWaitLimit,
        kind: 'tolling',
        days: 30,
        reason: 'The first wait ended late.',
      },
    ],
  },
  {
    key: XX_HM.secondWait,
    label: 'Second wait',
    releaseOn: { clockElapses: [XX_HM.secondWaitLimit] },
  },
]

export const XX_REVIEW_RESTORE_KIND: HoldKind = {
  key: 'xx.review_restore',
  label: 'Review restoration pause',
  onRelease: [{ type: 'restore_review_period' }],
}
