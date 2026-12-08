import { describe, expect, it } from 'vitest'
import { ENFORCEMENT_STATUSES } from '@/db/schema'
import { STATE_CATEGORIES } from '@/features/packs/schema/stateCategories'
import { filesMatching, statusAccess } from '@/test/sourceScan'

const STAFF_ENFORCEMENT = 'src/app/(staff)/staff/enforcement'

const EC_FILES = new Set([
  ...[
    'civilActionMoves',
    'civilActions',
    'cureCaseMove',
    'cureNotices',
    'cureProcedure',
    'cureStanding',
    'workPlanCure',
  ].map((name) => `src/features/enforcement/${name}.ts`),
  `${STAFF_ENFORCEMENT}/cureActions.ts`,
  `${STAFF_ENFORCEMENT}/cureForms.ts`,
  `${STAFF_ENFORCEMENT}/[caseId]/CureSection.tsx`,
  `${STAFF_ENFORCEMENT}/[caseId]/RemedySection.tsx`,
  'src/features/officeClosures/moveSubjectDues/cure.ts',
  'src/features/demo/me/maineCases.ts',
  'src/test/packSuite/enforcementCurePath.ts',
  'src/test/cureFixtures.ts',
])

const ROOTS = [
  'src/features/enforcement',
  STAFF_ENFORCEMENT,
  'src/features/officeClosures/moveSubjectDues',
  'src/features/demo/me',
  'src/test',
]

const CATEGORY_WORDS: readonly string[] = STATE_CATEGORIES
const KEYS_NOT_CATEGORIES = ENFORCEMENT_STATUSES.filter((key) => !CATEGORY_WORDS.includes(key))
const QUOTED_KEY = new RegExp(`['"\`](?:${KEYS_NOT_CATEGORIES.join('|')})['"\`]`)

const SET_CASE_STATUS_CALLERS = ['src/features/demo/me/maineCases.ts', 'src/test/cureFixtures.ts']

describe('cure notice and civil action files name no case status', () => {
  it('reads no case status', async () => {
    const hits = await filesMatching(ROOTS, statusAccess(ENFORCEMENT_STATUSES))
    expect(hits.filter((file) => EC_FILES.has(file))).toEqual([])
  })

  it('quotes a case status only where setCaseStatus is called until Task 5.27', async () => {
    const hits = await filesMatching(ROOTS, QUOTED_KEY)
    expect(hits.filter((file) => EC_FILES.has(file))).toEqual(SET_CASE_STATUS_CALLERS)
  })
})
