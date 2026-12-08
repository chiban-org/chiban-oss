import type { CaseKind } from '@/features/lifecycle/caseRef'

export const CASE_NOUNS: Readonly<Record<CaseKind, string>> = {
  application: 'application',
  enforcement_case: 'enforcement case',
  enforcement_order: 'order',
  citation: 'citation',
  inspection: 'inspection',
  records_request: 'records request',
  appeal: 'appeal',
  project_case: 'project',
  town_case: 'town case',
}
