import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { filesMatching } from '@/test/sourceScan'

const FEATURES = [
  'boards',
  'reviews',
  'inspections',
  'counter',
  'gates',
  'fees',
  'conditions',
  'determinations',
  'licenseChecks',
  'hearings',
  'building',
  'certificates',
  'enforcement',
  'appeals',
  'parcels',
  'permits',
  'permitReview',
  'temporaryUse',
  'templates',
  'rosters',
  'abutters',
  'notifications',
  'reports',
  'followUps',
  'documents',
  'publicSite',
  'cutover',
  'demo',
]

const CLOCK_ONLY_FEATURES = ['clocks', 'decisions', 'notices']

const PART_2_FOLDERS = [
  ...FEATURES.map((name) => `src/features/${name}`),
  'src/jobs',
  'src/app/(staff)/staff/counter',
  'src/app/(staff)/staff/enforcement',
  'src/app/(staff)/staff/parcels',
  'src/app/(staff)/staff/records',
  'src/test',
]

const READER =
  /CORE_STATES|CORE_TRANSITIONS|\bSTATE_LABELS\b|TERMINAL_STATES|isTerminalState|isTransitionAllowed|isCoreState|coreEquivalentOf|coreStatusOf|STATUS_TAB_STATES|\bCoreState\b|states'|\.core\b/

const PART_2_DELETED_LATER = ['src/test/lifecycleParity.ts', 'src/test/packSuite/labelPin.ts']

it('has no reader of the core state names left in these folders', async () =>
  expect(await filesMatching(PART_2_FOLDERS, READER)).toEqual(PART_2_DELETED_LATER))

it('has no reader of the core state names in the abutters schema file', async () =>
  expect(READER.test(await readFile('src/db/schema/abutters.ts', 'utf8'))).toBe(false))

const CLOCK_FOLDERS = [
  ...PART_2_FOLDERS,
  ...CLOCK_ONLY_FEATURES.map((name) => `src/features/${name}`),
]

it('reads no application clock by application_id in these folders', async () =>
  expect(await filesMatching(CLOCK_FOLDERS, /clocks\.applicationId/)).toEqual([]))
