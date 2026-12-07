export interface RecordedCoreOutcome {
  row: Record<string, string | null>
  clocks: { ruleKey: string; startDate: string; currentDue: string; status: string }[]
  queued: string[]
  records: string[]
  system: string[]
  audit: string[]
}

const ON_2027_03_10 = '2027-03-10'
const ON_2027_03_12 = '2027-03-12'
const APPLICATION_ISSUED = 'application_issued'
const APPLICATION_SUBMITTED = 'application_submitted'
const APPLICATION_TRANSITION = 'application.transition'
const CLOSED = 'closed'
const CLOSED_APPROVED = 'closed_approved'
const INSPECTION_CANCELLED = 'inspection_cancelled'

export const RECORDED_CORE_OUTCOMES: Readonly<Record<string, RecordedCoreOutcome>> = {
  'a permit issued, suspended, resumed and closed': {
    row: {
      state: CLOSED,
      stateCategory: CLOSED_APPROVED,
      substep: null,
      decidedOn: ON_2027_03_10,
      issuedOn: ON_2027_03_12,
      closureReason: 'final_inspection_passed',
      completedDate: null,
    },
    clocks: [],
    queued: [APPLICATION_ISSUED, APPLICATION_SUBMITTED],
    records: [],
    system: [],
    audit: [
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
    ],
  },
  'an application withdrawn': {
    row: {
      state: 'withdrawn',
      stateCategory: 'closed_other',
      substep: null,
      decidedOn: null,
      issuedOn: null,
      closureReason: null,
      completedDate: null,
    },
    clocks: [],
    queued: [APPLICATION_SUBMITTED],
    records: ['application_withdrawn'],
    system: ['application_withdrawn'],
    audit: [APPLICATION_TRANSITION],
  },
  'a permit expired by the system': {
    row: {
      state: 'expired',
      stateCategory: 'closed_other',
      substep: null,
      decidedOn: ON_2027_03_10,
      issuedOn: ON_2027_03_12,
      closureReason: null,
      completedDate: null,
    },
    clocks: [],
    queued: [APPLICATION_ISSUED, APPLICATION_SUBMITTED],
    records: [],
    system: [],
    audit: [
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
    ],
  },
  'a permit closed with a revoking reason': {
    row: {
      state: CLOSED,
      stateCategory: CLOSED_APPROVED,
      substep: null,
      decidedOn: ON_2027_03_10,
      issuedOn: ON_2027_03_12,
      closureReason: 'revoked_under_hold',
      completedDate: null,
    },
    clocks: [],
    queued: [APPLICATION_ISSUED, APPLICATION_SUBMITTED],
    records: [],
    system: [],
    audit: [
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
    ],
  },
  'suspended with an inspection booked': {
    row: {
      state: 'suspended',
      stateCategory: 'active',
      substep: null,
      decidedOn: ON_2027_03_10,
      issuedOn: ON_2027_03_12,
      closureReason: null,
      completedDate: null,
    },
    clocks: [],
    queued: [APPLICATION_ISSUED, APPLICATION_SUBMITTED, INSPECTION_CANCELLED],
    records: [],
    system: [],
    audit: [
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
    ],
  },
  'closed with an inspection booked': {
    row: {
      state: CLOSED,
      stateCategory: CLOSED_APPROVED,
      substep: null,
      decidedOn: ON_2027_03_10,
      issuedOn: ON_2027_03_12,
      closureReason: 'final_inspection_passed',
      completedDate: null,
    },
    clocks: [],
    queued: [APPLICATION_ISSUED, APPLICATION_SUBMITTED, INSPECTION_CANCELLED],
    records: [],
    system: [],
    audit: [
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
    ],
  },
  'revoked with an inspection booked': {
    row: {
      state: CLOSED,
      stateCategory: CLOSED_APPROVED,
      substep: null,
      decidedOn: ON_2027_03_10,
      issuedOn: ON_2027_03_12,
      closureReason: 'revoked_under_hold',
      completedDate: null,
    },
    clocks: [],
    queued: [APPLICATION_ISSUED, APPLICATION_SUBMITTED, INSPECTION_CANCELLED],
    records: [],
    system: [],
    audit: [
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
    ],
  },
  'expired with an inspection booked': {
    row: {
      state: 'expired',
      stateCategory: 'closed_other',
      substep: null,
      decidedOn: ON_2027_03_10,
      issuedOn: ON_2027_03_12,
      closureReason: null,
      completedDate: null,
    },
    clocks: [],
    queued: [APPLICATION_ISSUED, APPLICATION_SUBMITTED, INSPECTION_CANCELLED],
    records: [],
    system: [],
    audit: [
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
      APPLICATION_TRANSITION,
    ],
  },
}
