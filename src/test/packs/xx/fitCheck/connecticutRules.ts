import type { ClockRule, PackManifest } from '@/features/packs/schema'

export const XX_CT_ZONING_ACT = {
  label: 'Vellmora Zoning Act 8',
  url: 'https://laws.example/vellmora/zoning-act-8',
}
export const XX_CT_WETLANDS_ACT = {
  label: 'Vellmora Wetlands Act 22',
  url: 'https://laws.example/vellmora/wetlands-act-22',
}

export const XX_CT_WETLANDS_LINK = 'xx.wetlands_prerequisite'
export const XX_CT_RECEIVED = 'xx.received_by_board'
export const XX_CT_HEARING_OPENED = 'xx.hearing_opened'
export const XX_CT_HEARING_CLOSED = 'xx.hearing_closed'
export const XX_CT_EXTENSION_KIND = 'applicant_consent'

export const XX_CT_CLOCKS = {
  hearingStart: 'xx.ct.hearing_start',
  hearingClose: 'xx.ct.hearing_close',
  decision: 'xx.ct.decision',
} as const

const POOL = {
  key: 'xx.ct_pool',
  label: 'Extensions the applicant consents to',
  capDays: 65,
  citation: XX_CT_ZONING_ACT,
}

function chainedClock(
  clock: Pick<ClockRule, 'key' | 'label' | 'startEvent' | 'satisfiedBy'>,
  days: number,
): ClockRule {
  return {
    ...clock,
    kind: 'clock',
    version: 1,
    citation: XX_CT_ZONING_ACT,
    clockType: 'action_due',
    whose: 'board',
    length: { unit: 'days', value: days },
    direction: 'after',
    consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
    extension: { allowed: true, by: 'applicant_consent' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
    extensionKinds: [
      {
        key: XX_CT_EXTENSION_KIND,
        label: 'Extension the applicant consents to',
        actors: ['applicant'],
        citation: XX_CT_ZONING_ACT,
      },
    ],
    extensionPool: POOL.key,
  }
}

export const XX_CT_RULES: ClockRule[] = [
  chainedClock(
    {
      key: XX_CT_CLOCKS.hearingStart,
      label: 'Open the public hearing',
      startEvent: XX_CT_RECEIVED,
      satisfiedBy: [XX_CT_HEARING_OPENED],
    },
    65,
  ),
  chainedClock(
    {
      key: XX_CT_CLOCKS.hearingClose,
      label: 'Close the public hearing',
      startEvent: XX_CT_HEARING_OPENED,
      satisfiedBy: [XX_CT_HEARING_CLOSED],
    },
    35,
  ),
  {
    ...chainedClock(
      {
        key: XX_CT_CLOCKS.decision,
        label: 'Decide the zoning application',
        startEvent: XX_CT_HEARING_CLOSED,
        satisfiedBy: ['decided'],
      },
      65,
    ),
    bounds: { floor: { link: XX_CT_WETLANDS_LINK, event: 'decided', plusDays: 35 } },
  },
]

export const XX_CT_EVENTS: NonNullable<PackManifest['events']> = [
  {
    key: XX_CT_RECEIVED,
    label: 'Received by the zoning board',
    derived: {
      earliestOf: [
        { nextRegularMeeting: { boardKind: 'land_board', after: 'received' } },
        { event: 'received', offset: { unit: 'days', value: 35 } },
      ],
    },
  },
  { key: XX_CT_HEARING_OPENED, label: 'Public hearing opened' },
  { key: XX_CT_HEARING_CLOSED, label: 'Public hearing closed' },
]

export const XX_CT_POOLS: NonNullable<PackManifest['extensionPools']> = [POOL]
