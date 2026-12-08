import { describe, expect, it } from 'vitest'
import { CITATION_STATUSES } from '@/db/schema'
import { filesMatching, statusAccess } from '@/test/sourceScan'

const STAFF = 'src/app/(staff)/staff/enforcement'

const ROOTS = [
  'src/features/citations',
  'src/features/enforcement',
  'src/features/officeClosures',
  'src/features/templates/preview',
  'src/features/hearings',
  'src/components/enforcement',
  'src/test/packSuite',
  STAFF,
]

const E3_FILES = [
  'src/features/enforcement/workPlanCitation.ts',
  'src/features/officeClosures/moveSubjectDues/citations.ts',
  'src/features/templates/preview/citationSources.ts',
  'src/features/hearings/meetingView.ts',
  'src/components/enforcement/DueLine.tsx',
  'src/test/packSuite/citationPath.ts',
  `${STAFF}/citationActions.ts`,
  `${STAFF}/citationForms.ts`,
  `${STAFF}/citationHearingActions.ts`,
  `${STAFF}/[caseId]/CitationSection.tsx`,
  `${STAFF}/[caseId]/CitationForms.tsx`,
  `${STAFF}/[caseId]/CitationHearingForms.tsx`,
  `${STAFF}/[caseId]/citationPanelActions.ts`,
]

const ownedByE3 = (file: string) =>
  file.startsWith('src/features/citations/') || E3_FILES.includes(file)

describe('citation readers', () => {
  it('name no citation status next to a status or state', async () => {
    const hits = await filesMatching(ROOTS, statusAccess(CITATION_STATUSES))
    expect(hits.filter(ownedByE3)).toEqual([])
  })
})
