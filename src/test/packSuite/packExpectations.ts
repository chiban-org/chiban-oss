import { NOT_APPLICABLE, perPack } from '@/test/packSuite/perPack'

export const RECORDS_TITLE = perPack<string>('RECORDS_TITLE', [
  ['nh', 'Right-to-Know requests'],
  ['me', 'FOAA requests'],
  ['xx', 'Open Records inquiries'],
  ['ky', 'Open Records requests'],
])

export const PENDING_COPY = perPack<string>('PENDING_COPY', [
  ['nh', 'The application has not been marked complete, so the decision clock has not started.'],
  ['me', 'The decision deadline already runs from filing'],
  ['xx', 'The application has not been marked complete, so the decision clock has not started.'],
  ['ky', 'The application has not been marked complete.'],
])

export const DUE_DATE_MUST_SHOW = perPack<readonly string[]>('DUE_DATE_MUST_SHOW', [
  ['nh', ['| 2027-07-06 | 2027-07-06 | 2027-07-05 |']],
  ['me', []],
  ['xx', []],
  ['ky', ['| 2027-02-19 | 2027-02-16 | 2027-02-16 | 2027-02-12 |']],
])

export const DECISION_MUST_SHOW = perPack<Readonly<Record<string, readonly string[]>>>(
  'DECISION_MUST_SHOW',
  [
    ['nh', { 'variance approved': ['within 30 days after the vote (RSA 677:2)'] }],
    ['me', {}],
    ['xx', {}],
    ['ky', {}],
  ],
)

export const RUN_OUT_MUST_SHOW = perPack<readonly string[]>('RUN_OUT_MUST_SHOW', [
  ['nh', ['| 2027-06-18 | 2027-06-18 |', '| 2027-07-18 | 2027-07-18 |']],
  ['me', ['Refused by operation of law']],
  ['xx', []],
  ['ky', []],
])

export const ENFORCEMENT_MUST_SHOW = perPack<Readonly<Record<string, readonly string[]>>>(
  'ENFORCEMENT_MUST_SHOW',
  [
    ['nh', { 'zoning order served': ['## Plan on 2027-03-22'] }],
    ['me', { 'shoreland cure': ['## Plan on 2027-03-11', '2027-03-11'] }],
    ['xx', { 'zoning order served': ['## Plan on 2027-03-16'] }],
    [
      'ky',
      {
        'citation upheld at hearing': [
          'Hearing notice due | 2027-03-23',
          'Court appeal window ends | 2027-04-29',
        ],
      },
    ],
  ],
)

export const RECORDS_MUST_SHOW = perPack<readonly string[]>('RECORDS_MUST_SHOW', [
  ['nh', ['RK-2026-0001', 'RK-2026-0002', 'Response by']],
  [
    'me',
    [
      'FOAA-2026-0001',
      'FOAA-2026-0002',
      'Estimated response date (a good faith, nonbinding estimate)',
    ],
  ],
  ['xx', ['VR-2026-0001', 'VR-2026-0002']],
  ['ky', ['ORR-2027-0001', 'ORR-2027-0002', 'Earliest date the records will be available']],
])

export interface NoticeActivityCase {
  readonly caseLabel: string
  readonly shows: string
}

export const NOTICE_ACTIVITY = perPack<NoticeActivityCase>('NOTICE_ACTIVITY', [
  [
    'me',
    {
      caseLabel: 'subdivision in a source water area',
      shows: 'Recorded the source water protection area determination',
    },
  ],
  ['nh', NOT_APPLICABLE],
  ['xx', NOT_APPLICABLE],
  ['ky', NOT_APPLICABLE],
])
