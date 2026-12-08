import { describe, expect, it } from 'vitest'
import { ORDER_STATUSES } from '@/db/schema'
import { filesMatching, statusAccess } from '@/test/sourceScan'

const E2_ENFORCEMENT_FILES = [
  'answers',
  'appealCases',
  'appeals',
  'appealStayChecks',
  'courtOutcomes',
  'courtSteps',
  'fines',
  'findingSettle',
  'findingUses',
  'motionGate',
  'notices',
  'orderAvailability',
  'orderDetail',
  'orderIssue',
  'orderIssueChecks',
  'orderLifecycle',
  'orders',
  'service',
  'serviceEvents',
  'serviceStatus',
  'stay',
].map((name) => `src/features/enforcement/${name}.ts`)

const E2_FILES = new Set([
  ...E2_ENFORCEMENT_FILES,
  'src/features/lifecycle/kinds/enforcementOrder.ts',
  'src/features/officeClosures/moveSubjectDues/orders.ts',
  'src/features/templates/preview/orderSources.ts',
  'src/app/(staff)/staff/enforcement/[caseId]/OrdersSection.tsx',
  'src/app/(staff)/staff/enforcement/[caseId]/AppealsSection.tsx',
  'src/app/(staff)/staff/enforcement/[caseId]/CourtForms.tsx',
  'src/app/(staff)/staff/enforcement/[caseId]/ServiceForms.tsx',
  'src/app/(staff)/staff/enforcement/[caseId]/ServiceMethodFields.tsx',
  'src/app/(staff)/staff/enforcement/appealActions.ts',
  'src/app/(staff)/staff/enforcement/appealForms.ts',
  'src/app/(staff)/staff/enforcement/orderActions.ts',
  'src/app/(staff)/staff/enforcement/orderForms.ts',
  'src/app/(staff)/staff/enforcement/serviceActions.ts',
  'src/app/(staff)/staff/enforcement/serviceInputs.ts',
])

const ROOTS = [
  'src/features/enforcement',
  'src/features/lifecycle/kinds',
  'src/features/officeClosures/moveSubjectDues',
  'src/features/templates/preview',
  'src/app/(staff)/staff/enforcement',
]

describe('enforcement order readers name no order status', () => {
  it('leaves order status names out of the files E2 owns', async () => {
    const hits = await filesMatching(ROOTS, statusAccess(ORDER_STATUSES))
    expect(hits.filter((file) => E2_FILES.has(file))).toEqual([])
  })
})
