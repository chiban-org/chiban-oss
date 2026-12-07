import path from 'node:path'
import { expect, it } from 'vitest'
import { filesMatching } from '@/test/sourceScan'

const ROOT = path.resolve(__dirname, '../../../..')
const inRoot = (relative: string) => path.join(ROOT, relative)

const READER_FOLDERS = [
  'src/features/applications',
  'src/app/(staff)/staff/applications',
  'src/app/(public)/portal',
  'src/features/portal',
  'src/features/queue',
  'src/features/search',
  'src/components',
  'src/features/contractors',
  'src/features/staffHome',
  'src/features/lifecycle/readers',
  'src/features/boards',
  'src/features/reviews',
  'src/features/inspections',
  'src/features/counter',
  'src/features/gates',
  'src/features/fees',
  'src/features/conditions',
  'src/features/determinations',
  'src/features/licenseChecks',
  'src/features/hearings',
  'src/features/building',
  'src/features/certificates',
  'src/features/enforcement',
  'src/features/appeals',
  'src/features/parcels',
  'src/features/permits',
  'src/features/permitReview',
  'src/features/temporaryUse',
  'src/features/templates',
  'src/features/rosters',
  'src/features/abutters',
  'src/features/notifications',
  'src/features/reports',
  'src/features/followUps',
  'src/features/documents',
  'src/features/publicSite',
  'src/features/cutover',
  'src/features/demo',
  'src/jobs',
  'src/app/(staff)/staff/counter',
  'src/app/(staff)/staff/enforcement',
  'src/app/(staff)/staff/parcels',
  'src/app/(staff)/staff/records',
]

const LITERAL_STATE_READ =
  /\[\s*'(?:draft|submitted|under_review|decided|issued|closed|denied|withdrawn|expired|suspended)'\s*,\s*'(?:draft|submitted|under_review|decided|issued|closed|denied|withdrawn|expired|suspended)'|[sS]tate\}?\s*(?:===|!==|==|!=|<>|=)\s*'(?:submitted|under_review|decided|issued|closed|denied|withdrawn|expired|suspended)'|'(?:submitted|under_review|decided|issued|closed|denied|withdrawn|expired|suspended)'\s*(?:===|!==|==|!=)\s*[\w.?]*[sS]tate\b|\b(?:eq|ne)\([\w.]*\.state,\s*'(?:submitted|under_review|decided|issued|closed|denied|withdrawn|expired|suspended)'\)/

const QUEUE_STATUS_VOCABULARY = ['src/features/queue/stateScopes.ts']

const CUTOVER_FILE_VALUES = ['src/features/cutover/columns.ts', 'src/features/cutover/parseRows.ts']

const HISTORY_WORDS_FOR_UNDECLARED_STATES = ['src/features/applications/activityPhrase.ts']

const OTHER_RECORD_STATUSES = [
  'src/app/(staff)/staff/records/requests/requestForms.ts',
  'src/features/enforcement/findingSettle.ts',
]

const NOT_APPLICATION_STATE_READS = [
  ...QUEUE_STATUS_VOCABULARY,
  ...CUTOVER_FILE_VALUES,
  ...HISTORY_WORDS_FOR_UNDECLARED_STATES,
  ...OTHER_RECORD_STATUSES,
].map(inRoot)

it('compares no application state with a literal core state name outside the draft', async () => {
  const hits = await filesMatching(READER_FOLDERS.map(inRoot), LITERAL_STATE_READ)
  expect(hits.filter((file) => !NOT_APPLICATION_STATE_READS.includes(file))).toEqual([])
})

it('lists only files that still hold the words it excuses', async () => {
  const hits = await filesMatching(READER_FOLDERS.map(inRoot), LITERAL_STATE_READ)
  expect(NOT_APPLICATION_STATE_READS.filter((file) => !hits.includes(file))).toEqual([])
})
