import { describe, expect, it } from 'vitest'
import { ENFORCEMENT_STATUSES } from '@/db/schema'
import { filesMatching, statusAccess } from '@/test/sourceScan'

const E1_ENFORCEMENT_FILES = [
  'access',
  'caseDetail',
  'caseDueIndex',
  'caseLifecycle',
  'caseList',
  'caseListChips',
  'caseListParams',
  'caseMoveChecks',
  'caseMoves',
  'caseNextStep',
  'casePlanInputs',
  'caseQueue',
  'cases',
  'caseStageInput',
  'caseTransitions',
  'caseView',
  'chipStatus',
  'complaintAttach',
  'complaintCandidates',
  'complaints',
  'complaintShells',
  'counsel',
  'counselOrderBlocks',
  'counselPacket',
  'findingChanges',
  'findings',
  'findingSettle',
  'labels',
  'openCaseReuse',
  'panelPriority',
  'publicText',
  'recordSource',
  'stageStrip',
  'workPlan',
  'workPlanInput',
  'workPlanSteps',
  'workPlanTypes',
].map((name) => `src/features/enforcement/${name}.ts`)

const E1_READER_FILES = new Set([
  ...E1_ENFORCEMENT_FILES,
  'src/features/staffHome/enforcementHome.ts',
  'src/features/staffNav/navEntries.ts',
  'src/features/parcels/openGroupsEnforcement.ts',
  'src/features/parcels/parcelHistory.ts',
  'src/features/parcels/unresolvedView.ts',
  'src/features/search/recordMatchesEnforcement.ts',
])

const ROOTS = [
  'src/features/enforcement',
  'src/features/staffHome',
  'src/features/staffNav',
  'src/features/parcels',
  'src/features/search',
]

describe('enforcement case readers name no case status', () => {
  it('leaves status names only in the files Task 5.27 deletes', async () => {
    const hits = await filesMatching(ROOTS, statusAccess(ENFORCEMENT_STATUSES))
    expect(hits.filter((file) => E1_READER_FILES.has(file))).toEqual([
      'src/features/enforcement/caseTransitions.ts',
    ])
  })
})
