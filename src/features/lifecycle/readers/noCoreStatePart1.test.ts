import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { filesMatching } from '@/test/sourceScan'

const ROOT = path.resolve(__dirname, '../../../..')
const inRoot = (...parts: string[]) => path.join(ROOT, ...parts)

const PART_1_FOLDERS = [
  inRoot('src/features/applications'),
  inRoot('src/app/(staff)/staff/applications'),
  inRoot('src/app/(public)/portal'),
  inRoot('src/features/portal'),
  inRoot('src/features/queue'),
  inRoot('src/features/search'),
  inRoot('src/components'),
  inRoot('src/features/contractors'),
  inRoot('src/features/staffHome'),
  inRoot('src/features/lifecycle/readers'),
]

const PART_1_DELETED_LATER = [
  'src/features/applications/applicationTypeSchema.ts',
  'src/features/applications/context.ts',
  'src/features/applications/nextStep.ts',
  'src/features/applications/stateLabel.ts',
  'src/features/applications/states.ts',
  'src/features/applications/submitApplication.ts',
  'src/features/applications/transition.ts',
  'src/features/applications/transitionActor.ts',
  'src/features/applications/transitionEffects.ts',
  'src/features/applications/transitionHold.ts',
  'src/features/applications/workPath.ts',
  'src/features/applications/workPlan.ts',
  'src/features/applications/workPlanTypes.ts',
  'src/features/applications/workSentence.ts',
].map((file) => inRoot(file))

const PART_1_PENDING = [
  'src/app/(staff)/staff/applications/[applicationId]/actions.ts',
  'src/app/(staff)/staff/applications/[applicationId]/buildingForms.tsx',
  'src/app/(staff)/staff/applications/[applicationId]/feePanels.tsx',
  'src/app/(staff)/staff/applications/[applicationId]/limitedReview.tsx',
  'src/app/(staff)/staff/applications/[applicationId]/nextStepCard.tsx',
  'src/app/(staff)/staff/applications/[applicationId]/panels.tsx',
  'src/app/(staff)/staff/applications/[applicationId]/planActionForm.tsx',
  'src/app/(staff)/staff/applications/[applicationId]/recordStage.ts',
  'src/components/config/ApplicationTypeParts.tsx',
  'src/components/config/WorkflowEditor.tsx',
  'src/components/config/WorkflowPreview.tsx',
  'src/components/queue/queueTestKit.tsx',
  'src/features/applications/activityPhrase.ts',
  'src/features/applications/amendForm.ts',
  'src/features/applications/boardRequirements.ts',
  'src/features/applications/chipStatus.ts',
  'src/features/applications/documentChecklist.ts',
  'src/features/applications/documentItemAccess.ts',
  'src/features/applications/limitedApplicationView.ts',
  'src/features/applications/lockApplication.ts',
  'src/features/applications/panelPriority.ts',
  'src/features/applications/pinnedNextMoves.ts',
  'src/features/applications/plan/pinnedPlan.ts',
  'src/features/applications/recordSource.ts',
  'src/features/applications/recordView.ts',
  'src/features/applications/staffApplicationView.ts',
  'src/features/applications/stageStrip.ts',
  'src/features/applications/statusText.ts',
  'src/features/applications/viewGates.ts',
  'src/features/contractors/dashboardDocuments.ts',
  'src/features/portal/endApplication.ts',
  'src/features/portal/portalStateLabel.ts',
  'src/features/portal/portalView.ts',
  'src/features/queue/queueChips.ts',
  'src/features/queue/queueFacets.ts',
  'src/features/queue/queueFilterSql.ts',
  'src/features/queue/queueParams.ts',
  'src/features/queue/queueRedirect.ts',
  'src/features/queue/stateScopes.ts',
  'src/features/queue/workQueue.ts',
].map((file) => inRoot(file))

const READER =
  /CORE_STATES|CORE_TRANSITIONS|STATE_LABELS|TERMINAL_STATES|isTerminalState|isTransitionAllowed|isCoreState|coreEquivalentOf|coreStatusOf|STATUS_TAB_STATES|\bCoreState\b|states'|\.core\b/

describe('readers of an application state, part 1', () => {
  it('has no reader of the core state names left in these folders', async () =>
    expect(await filesMatching(PART_1_FOLDERS, READER)).toEqual(
      [...PART_1_DELETED_LATER, ...PART_1_PENDING].sort(),
    ))

  it('reads no application clock by application_id in these folders', async () =>
    expect(await filesMatching(PART_1_FOLDERS, /clocks\.applicationId/)).toEqual([]))
})
